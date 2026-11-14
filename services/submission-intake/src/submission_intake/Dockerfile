FROM ghcr.io/astral-sh/uv:0.11.7 AS uv
FROM python:3.13-slim

ENV PYTHONNOUSERSITE=1 \
    TIKTOKEN_CACHE_DIR=/opt/atlas-tokenizer \
    UV_PROJECT_ENVIRONMENT=/opt/atlas-venv

COPY --from=uv /uv /uvx /bin/

WORKDIR /app/submission_intake
COPY services/submission-intake/src/submission_intake/pyproject.toml services/submission-intake/src/submission_intake/uv.lock services/submission-intake/src/submission_intake/uv.toml ./
RUN uv sync --frozen --no-dev --no-install-project
RUN /opt/atlas-venv/bin/python -c "import tiktoken; tiktoken.get_encoding('cl100k_base')"

COPY services/submission-intake/src/submission_intake/ ./
COPY contracts/ /app/contracts/
ENV ATLAS_CONTRACTS_DIR=/app/contracts

EXPOSE 8089

RUN PYTHONDONTWRITEBYTECODE= /opt/atlas-venv/bin/python -m compileall -q $(/opt/atlas-venv/bin/python -c "import sysconfig as s; print(s.get_paths()['stdlib'], s.get_paths()['purelib'])") || true; \
    PYTHONDONTWRITEBYTECODE= /opt/atlas-venv/bin/python -m compileall -q .

CMD ["/opt/atlas-venv/bin/python", "main.py"]
