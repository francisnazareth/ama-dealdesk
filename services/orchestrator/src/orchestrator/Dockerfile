FROM ghcr.io/astral-sh/uv:0.11.7 AS uv
FROM python:3.13-slim

ENV PYTHONNOUSERSITE=1 \
    UV_PROJECT_ENVIRONMENT=/opt/atlas-venv

COPY --from=uv /uv /uvx /bin/

WORKDIR /app/user_agent
COPY services/orchestrator/src/orchestrator/pyproject.toml services/orchestrator/src/orchestrator/uv.lock services/orchestrator/src/orchestrator/uv.toml ./
RUN uv sync --frozen --no-dev --no-install-project

COPY services/orchestrator/src/orchestrator/ ./
COPY contracts/ /app/contracts/
COPY exposure-reconstruction-data-seed/ /app/data/seed/
COPY technical-pricing-seed/ /app/data/seed/
COPY terms-drafting-seed/ /app/data/seed/
COPY model-governance-seed/ /app/data/seed/
ENV ATLAS_CONTRACTS_DIR=/app/contracts
ENV DATA_SEED_DIR=/app/data/seed
ENV DATA_RUNS_DIR=/app/data/runs
ENV EXPOSURE_RECONSTRUCTION_SCHEMA_DIR=/app/contracts/schemas/v1.1.0

EXPOSE 8088

# Precompile Python bytecode at build time so cold starts don't pay for it.
# These base images ship almost none of the standard library precompiled
# (~2% of stdlib .py files, on both Debian-slim and Azure Linux), so without
# this every new container recompiles hundreds of stdlib modules on first
# import. Dependencies are best-effort (`|| true`) so a stray unparsable file
# vendored by a third-party package can't fail the build; application code is
# compiled strictly so a syntax error surfaces at build time rather than at
# container start.
# PYTHONDONTWRITEBYTECODE is cleared for these commands only: it blocks
# bytecode *writes*, not *reads*, so images that set it still benefit.
RUN PYTHONDONTWRITEBYTECODE= /opt/atlas-venv/bin/python -m compileall -q $(/opt/atlas-venv/bin/python -c "import sysconfig as s; print(s.get_paths()['stdlib'], s.get_paths()['purelib'])") || true; \
    PYTHONDONTWRITEBYTECODE= /opt/atlas-venv/bin/python -m compileall -q .

CMD ["/opt/atlas-venv/bin/python", "main.py"]