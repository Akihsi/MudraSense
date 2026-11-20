FROM python:3.11-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
      libglib2.0-0 libxcb1 libgl1 libsm6 libxext6 libxrender1 \
    && rm -rf /var/lib/apt/lists/*

# Hugging Face runs containers as user 1000
RUN useradd -m -u 1000 user
ENV HOME=/home/user PATH=/home/user/.local/bin:$PATH YOLO_CONFIG_DIR=/tmp/ultralytics
WORKDIR /home/user/app

COPY --chown=user requirement.txt .
RUN pip install --no-cache-dir torch torchvision --index-url https://download.pytorch.org/whl/cpu \
    && pip install --no-cache-dir -r requirement.txt gunicorn

COPY --chown=user . .
USER user
EXPOSE 7860
CMD ["gunicorn", "-b", "0.0.0.0:7860", "-w", "1", "--threads", "4", "--timeout", "300", "app:app"]