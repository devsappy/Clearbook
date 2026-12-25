FROM python:3.11-slim
WORKDIR /app
RUN addgroup --system app && adduser --system --ingroup app appuser
COPY requirements.txt /app/requirements.txt
RUN pip install --no-cache-dir -r /app/requirements.txt
COPY . /app/
RUN mkdir -p /app/data && chown -R appuser:app /app
USER appuser
ENV PORT=8000
EXPOSE 8000
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT}"]
