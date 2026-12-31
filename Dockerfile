# Use Python 3.14 slim image (matches CI, Ruff and Mypy settings)
FROM python:3.14-slim

# Set working directory
WORKDIR /app

# Install system dependencies (FFmpeg is required for TTS playback)
RUN apt-get update && apt-get install -y \
    gcc \
    ffmpeg \
    && rm -rf /var/lib/apt/lists/*

# Copy requirements and install Python dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy application code
COPY . .

# Create non-root user
RUN useradd --create-home --shell /bin/bash app \
    && mkdir -p /app/data /app/logs \
    && chown -R app:app /app
USER app

# Run the bot
CMD ["python", "bot.py"]
