"""
AFK (Away From Keyboard) System
Allows users to set AFK status with custom reasons and auto-responds to mentions
"""

import asyncio
from datetime import datetime, timezone
from pathlib import Path
from typing import cast

import aiosqlite
import discord
from discord import app_commands
from discord.ext import commands


class AFKSystem(commands.Cog):
    """AFK System for automatic away message responses"""
    
    def __init__(self, bot: commands.Bot):
        self.bot = bot
        self.database_path = Path("data/afk.db")
        self.afk_cache: dict[tuple[int, int], dict] = {}  # (user_id, guild_id) -> data
        self.ignored_channels_cache: set[int] = set() # Cache for ignored channels
        self.ready = asyncio.Event()
        
    async def cog_load(self):
        """Initialize the AFK system when the cog loads"""
        await self.init_database()
        await self.load_afk_cache()
        await self.load_ignored_channels()
        self.ready.set()
        
    async def init_database(self):
        """Initialize the AFK database"""
        # Ensure data directory exists
        self.database_path.parent.mkdir(exist_ok=True)
        
        async with aiosqlite.connect(self.database_path) as db:
            async with db.execute("PRAGMA table_info(afk_users)") as cursor:
                columns = await cursor.fetchall()
            pk_columns = [row[1] for row in sorted(columns, key=lambda row: row[5]) if row[5] > 0]
            has_guild = any(row[1] == "guild_id" for row in columns)
            if columns and (pk_columns != ["user_id", "guild_id"] or not has_guild):
                # Migrate legacy global AFK table to per-guild AFK rows.
                await db.execute("ALTER TABLE afk_users RENAME TO afk_users_legacy")
                await db.execute(
                    """
                    CREATE TABLE afk_users (
                        user_id INTEGER NOT NULL,
                        guild_id INTEGER NOT NULL,
                        reason TEXT,
                        set_time TEXT NOT NULL,
                        mention_count INTEGER DEFAULT 0,
                        PRIMARY KEY (user_id, guild_id)
                    )
                    """
                )
                await db.execute(
                    """
                    INSERT OR REPLACE INTO afk_users (user_id, guild_id, reason, set_time, mention_count)
                    SELECT user_id, guild_id, reason, set_time, mention_count FROM afk_users_legacy
                    """
                )
                await db.execute("DROP TABLE afk_users_legacy")
            else:
                await db.execute(
                    """
                    CREATE TABLE IF NOT EXISTS afk_users (
                        user_id INTEGER NOT NULL,
                        guild_id INTEGER NOT NULL,
                        reason TEXT,
                        set_time TEXT NOT NULL,
                        mention_count INTEGER DEFAULT 0,
                        PRIMARY KEY (user_id, guild_id)
                    )
                    """
                )
            await db.execute("""
                CREATE TABLE IF NOT EXISTS ignored_channels (
                    channel_id INTEGER PRIMARY KEY,
                    guild_id INTEGER NOT NULL
                )
            """)
            await db.commit()

    async def load_ignored_channels(self):
        """Load ignored channels into cache"""
        async with aiosqlite.connect(self.database_path) as db:
            cursor = await db.execute("SELECT channel_id FROM ignored_channels")
            rows = await cursor.fetchall()
            self.ignored_channels_cache = {row[0] for row in rows}
            
    async def load_afk_cache(self):
        """Load all AFK users into cache for quick access"""
        async with aiosqlite.connect(self.database_path) as db:
            cursor = await db.execute("SELECT user_id, guild_id, reason, set_time, mention_count FROM afk_users")
            rows = await cursor.fetchall()
            
            for row in rows:
                user_id, guild_id, reason, set_time, mention_count = row
                self.afk_cache[(user_id, guild_id)] = {
                    'guild_id': guild_id,
                    'reason': reason,
                    'set_time': set_time,
                    'mention_count': mention_count
                }
                
    async def set_afk(self, user_id: int, guild_id: int, reason: str | None = None):
        """Set a user as AFK"""
        current_time = datetime.now(timezone.utc).isoformat()
        afk_reason = reason or "No reason provided"
        
        async with aiosqlite.connect(self.database_path) as db:
            await db.execute("""
                INSERT OR REPLACE INTO afk_users (user_id, guild_id, reason, set_time, mention_count)
                VALUES (?, ?, ?, ?, 0)
            """, (user_id, guild_id, afk_reason, current_time))
            await db.commit()
            
        # Update cache
        self.afk_cache[(user_id, guild_id)] = {
            'guild_id': guild_id,
            'reason': afk_reason,
            'set_time': current_time,
            'mention_count': 0
        }
        
    async def remove_afk(self, user_id: int, guild_id: int):
        """Remove a user from AFK status in one guild"""
        async with aiosqlite.connect(self.database_path) as db:
            await db.execute(
                "DELETE FROM afk_users WHERE user_id = ? AND guild_id = ?",
                (user_id, guild_id),
            )
            await db.commit()
            
        # Remove from cache
        self.afk_cache.pop((user_id, guild_id), None)
            
    async def increment_mention_count(self, user_id: int, guild_id: int):
        """Increment the mention count for an AFK user in one guild"""
        key = (user_id, guild_id)
        if key in self.afk_cache:
            self.afk_cache[key]['mention_count'] += 1
            
            async with aiosqlite.connect(self.database_path) as db:
                await db.execute("""
                    UPDATE afk_users SET mention_count = mention_count + 1 
                    WHERE user_id = ? AND guild_id = ?
                """, (user_id, guild_id))
                await db.commit()
                
    def is_afk(self, user_id: int, guild_id: int) -> bool:
        """Check if a user is currently AFK in one guild"""
        return (user_id, guild_id) in self.afk_cache
        
    def get_afk_info(self, user_id: int, guild_id: int) -> dict | None:
        """Get AFK information for a user in one guild"""
        return self.afk_cache.get((user_id, guild_id))
        
    def _afk_duration_seconds(self, set_time_str: str) -> float:
        """Return elapsed AFK duration in seconds for sorting (unparseable timestamps sort last)."""
        try:
            set_time = datetime.fromisoformat(set_time_str)
            if set_time.tzinfo is None:
                set_time = set_time.replace(tzinfo=timezone.utc)
            return (datetime.now(timezone.utc) - set_time).total_seconds()
        except (TypeError, ValueError):
            return -1.0

    def format_afk_duration(self, set_time_str: str) -> str:
        """Format the AFK duration into a human-readable string"""
        try:
            set_time = datetime.fromisoformat(set_time_str)
            current_time = datetime.now(timezone.utc)
            duration = current_time - set_time
            
            days = duration.days
            hours, remainder = divmod(duration.seconds, 3600)
            minutes, _ = divmod(remainder, 60)
            
            if days > 0:
                return f"{days}d {hours}h {minutes}m"
            elif hours > 0:
                return f"{hours}h {minutes}m"
            else:
                return f"{minutes}m"
        except:
            return "unknown time"

    @commands.hybrid_command(
        name="afk",
        help="Set yourself as AFK with an optional reason",
        usage="afk [reason]"
    )
    @app_commands.describe(reason="The reason you're going AFK (optional)")
    @commands.guild_only()
    async def set_afk_command(self, ctx: commands.Context, *, reason: str | None = None):
        """Set yourself as AFK"""
        await self.ready.wait()
        
        if not ctx.guild:
            embed = discord.Embed(
                title=" Server Only",
                description="This command can only be used in a server.",
                color=discord.Color.red()
            )
            await ctx.send(embed=embed, ephemeral=True)
            return
            
        # Check if user is already AFK
        was_afk = self.is_afk(ctx.author.id, ctx.guild.id)
        if was_afk:
            action_text = "updated"
        else:
            action_text = "set"
        
        # Set user as AFK
        await self.set_afk(ctx.author.id, ctx.guild.id, reason)
        
        # Create response embed
        embed = discord.Embed(
            description=f"**{ctx.author.display_name}** is now AFK" + (f": {reason[:150]}" if reason else ""),
            color=0x000000
        )
        embed.set_footer(text=f"AFK Status {action_text.title()}")
        embed.timestamp = datetime.now(timezone.utc)
        
        await ctx.send(embed=embed)

    @commands.command(
        name="unafk",
        help="Remove your AFK status manually",
        aliases=["back", "return"]
    )
    @commands.guild_only()
    async def remove_afk_command(self, ctx: commands.Context):
        """Manually remove AFK status"""
        await self.ready.wait()
        
        if not self.is_afk(ctx.author.id, ctx.guild.id):
            embed = discord.Embed(
                description="You're not currently set as AFK.",
                color=0x000000
            )
            await ctx.send(embed=embed, ephemeral=True)
            return
            
        # Get AFK info before removing
        afk_info = self.get_afk_info(ctx.author.id, ctx.guild.id)
        await self.remove_afk(ctx.author.id, ctx.guild.id)
        
        # Create welcome back embed
        embed = discord.Embed(
            description=f"**{ctx.author.display_name}** is no longer AFK",
            color=0x000000
        )
        
        if afk_info:
            duration = self.format_afk_duration(afk_info['set_time'])
            mention_count = afk_info['mention_count']
            
            details = f"AFK Duration: {duration}"
            if mention_count > 0:
                details += f" • Mentions: {mention_count}"
            embed.set_footer(text=details)
        else:
            embed.set_footer(text="Manually returned from AFK")
            
        embed.timestamp = datetime.now(timezone.utc)
        await ctx.send(embed=embed)

    @commands.hybrid_command(
        name="afklist",
        help="List all currently AFK users in the server",
        aliases=["afkstatus", "whoafk"]
    )
    @commands.guild_only()
    async def afk_list_command(self, ctx: commands.Context):
        """Show all currently AFK users in the server"""
        await self.ready.wait()
        
        if not ctx.guild:
            embed = discord.Embed(
                description="This command can only be used in a server.",
                color=0x000000
            )
            await ctx.send(embed=embed, ephemeral=True)
            return
            
        # Get AFK users in this guild
        guild_afk_users = []
        for (user_id, guild_id), afk_data in self.afk_cache.items():
            if guild_id == ctx.guild.id:
                member = ctx.guild.get_member(user_id)
                if member:  # Only include users still in the server
                    duration = self.format_afk_duration(afk_data['set_time'])
                    guild_afk_users.append({
                        'member': member,
                        'reason': afk_data['reason'],
                        'duration': duration,
                        'duration_seconds': self._afk_duration_seconds(afk_data['set_time']),
                        'mentions': afk_data['mention_count']
                    })
                    
        if not guild_afk_users:
            embed = discord.Embed(
                description="No users are currently AFK in this server.",
                color=0x000000
            )
            await ctx.send(embed=embed)
            return
            
        # Sort by AFK duration (longest first)
        guild_afk_users.sort(key=lambda x: x['duration_seconds'], reverse=True)
        
        # Create embed with AFK users
        embed = discord.Embed(
            title="Currently AFK Users",
            description=f"{len(guild_afk_users)} user(s) in {ctx.guild.name}",
            color=0x000000
        )
        
        # Show up to 10 users
        display_count = min(len(guild_afk_users), 10)
        for i in range(display_count):
            afk_user = guild_afk_users[i]
            member = afk_user['member']
            reason = afk_user['reason'][:100] if len(afk_user['reason']) > 100 else afk_user['reason']
            
            field_value = f"Reason: {reason}\n"
            field_value += f"Duration: {afk_user['duration']} • Mentions: {afk_user['mentions']}"
            
            embed.add_field(
                name=member.display_name,
                value=field_value,
                inline=False
            )
            
        if len(guild_afk_users) > 10:
            embed.set_footer(text=f"Showing 10 of {len(guild_afk_users)} AFK users")
        else:
            embed.set_footer(text=f"Total: {len(guild_afk_users)} AFK users")
            
        embed.timestamp = datetime.now(timezone.utc)
        await ctx.send(embed=embed)

    @commands.command(name="afkignore", help="Toggle ignoring AFK mentions in this channel")
    @commands.has_permissions(manage_channels=True)
    @commands.guild_only()
    async def afk_ignore(self, ctx: commands.Context):
        """Toggle ignoring AFK mentions in this channel"""
        await self.ready.wait()
        
        if not ctx.guild:
            return

        channel = cast(discord.TextChannel, ctx.channel)
        channel_id = channel.id
        guild_id = ctx.guild.id
        
        if channel_id in self.ignored_channels_cache:
            # Remove from ignore list
            async with aiosqlite.connect(self.database_path) as db:
                await db.execute("DELETE FROM ignored_channels WHERE channel_id = ?", (channel_id,))
                await db.commit()
            self.ignored_channels_cache.remove(channel_id)
            await ctx.send(f"✅ AFK mentions are now **enabled** in {channel.mention}")
        else:
            # Add to ignore list
            async with aiosqlite.connect(self.database_path) as db:
                await db.execute("INSERT INTO ignored_channels (channel_id, guild_id) VALUES (?, ?)", (channel_id, guild_id))
                await db.commit()
            self.ignored_channels_cache.add(channel_id)
            await ctx.send(f"🚫 AFK mentions are now **disabled** in {channel.mention}")

    @commands.command(name="afkignored", help="List channels where AFK mentions are ignored")
    @commands.guild_only()
    async def afk_ignored(self, ctx: commands.Context):
        """List channels where AFK mentions are ignored"""
        await self.ready.wait()
        
        if not ctx.guild:
            return

        ignored_channels = []
        for channel_id in self.ignored_channels_cache:
            channel = ctx.guild.get_channel(channel_id)
            if channel:
                ignored_channels.append(channel.mention)
                
        if not ignored_channels:
            await ctx.send("AFK mentions are enabled in all channels.")
        else:
            await ctx.send(f"AFK mentions are ignored in: {', '.join(ignored_channels)}")

    @commands.command(name="afkreset", help="Reset AFK status for a user (Admin only)")
    @commands.has_permissions(manage_messages=True)
    @commands.guild_only()
    async def afk_reset(self, ctx: commands.Context, member: discord.Member):
        """Reset AFK status for a user"""
        await self.ready.wait()
        
        if not self.is_afk(member.id, ctx.guild.id):
            await ctx.send(f"{member.display_name} is not AFK.")
            return
            
        await self.remove_afk(member.id, ctx.guild.id)
        await ctx.send(f"✅ Reset AFK status for {member.display_name}")

    @commands.command(name="afkclear", help="Clear AFK status for a user (Admin only)")
    @commands.has_permissions(manage_messages=True)
    @commands.guild_only()
    async def afk_clear(self, ctx: commands.Context, member: discord.Member):
        """Clear AFK status for a user (Alias for reset)"""
        await self.afk_reset(ctx, member)

    @commands.Cog.listener()
    async def on_message(self, message: discord.Message):
        """Handle messages to check for AFK users and auto-return"""
        # Ignore bot messages
        if message.author.bot:
            return
            
        # Ignore DMs
        if not message.guild:
            return
            
        await self.ready.wait()
        
        # Check if the message author is AFK and should be returned
        if self.is_afk(message.author.id, message.guild.id):
            afk_info = self.get_afk_info(message.author.id, message.guild.id)
            if afk_info:
                duration = self.format_afk_duration(afk_info['set_time'])
                mention_count = afk_info['mention_count']
                
                # Remove from AFK
                await self.remove_afk(message.author.id, message.guild.id)
                
                # Send welcome back message
                embed = discord.Embed(
                    description=f"**{message.author.display_name}** is no longer AFK",
                    color=0x000000
                )
                footer_text = f"Was AFK for {duration}"
                if mention_count > 0:
                    footer_text += f" • {mention_count} mentions received"
                embed.set_footer(text=footer_text)
                
                try:
                    await message.channel.send(embed=embed, delete_after=10)
                except:
                    pass  # Ignore if we can't send messages
                    
        # Check for mentions of AFK users
        if message.mentions:
            # Check if channel is ignored
            if message.channel.id in self.ignored_channels_cache:
                return

            for mentioned_user in message.mentions:
                # Skip if mentioning themselves
                if mentioned_user.id == message.author.id:
                    continue
                    
                if self.is_afk(mentioned_user.id, message.guild.id):
                    afk_info = self.get_afk_info(mentioned_user.id, message.guild.id)
                    if afk_info and afk_info['guild_id'] == message.guild.id:
                        # Increment mention count
                        await self.increment_mention_count(mentioned_user.id, message.guild.id)
                        
                        # Create AFK response
                        duration = self.format_afk_duration(afk_info['set_time'])
                        reason = afk_info['reason']
                        
                        if reason and reason != "No reason provided":
                            description = f"**{mentioned_user.display_name}** is currently AFK: {reason[:150]}"
                        else:
                            description = f"**{mentioned_user.display_name}** is currently AFK"
                        
                        embed = discord.Embed(
                            description=description,
                            color=0x000000
                        )
                        embed.set_footer(text=f"AFK for {duration} • {afk_info['mention_count'] + 1} mentions")
                        
                        try:
                            await message.channel.send(embed=embed, delete_after=15)
                        except:
                            pass  # Ignore if we can't send messages
                        
                        # Only respond once per message, even if multiple AFK users are mentioned
                        break


async def setup(bot: commands.Bot):
    await bot.add_cog(AFKSystem(bot))