# Atlas Treaty Orchestrator

A Python [Agent Framework](https://github.com/microsoft/agent-framework) agent
hosted on Microsoft Foundry using the Responses protocol. It proposes typed
handoffs between underwriting specialist agents while preserving human authority
over pricing acceptance, final terms, and bind.

## How it works

The agent uses `FoundryChatClient` and is served by `ResponsesHostServer`.
Configuration is supplied only through environment variables:

- `FOUNDRY_PROJECT_ENDPOINT` — the full Foundry project endpoint
- `FOUNDRY_MODEL_DEPLOYMENT_NAME` — an existing model deployment name

Copy `src/orchestrator/.env.example` to `src/orchestrator/.env` for local
development. `.env` is ignored and must not be committed.

## Option 1: Azure Developer CLI (`azd`)

### Prerequisites

1. **Azure Developer CLI (`azd`)** — [Install azd](https://learn.microsoft.com/en-us/azure/developer/azure-developer-cli/install-azd)
2. Install the AI agent extension:
   ```bash
   azd ext install microsoft.foundry
   ```
3. Authenticate:
   ```bash
   azd auth login
   ```

### Run the agent locally

```bash
cd services/orchestrator
azd ai agent run --no-client
```

The agent host will start on `http://localhost:8088`.

### Health endpoints

- `GET /live` verifies that the HTTP process is running. It does not invoke Foundry and is
  used by the Container Apps liveness and readiness probes.
- `GET /health` invokes the configured Foundry model with a synthetic `HEALTH-CHECK` treaty
  and returns the model response. A successful response has HTTP status `200` and
  `status: "healthy"`; timeouts, invocation failures, and empty model responses return
  HTTP status `503`.

Calling `/health` consumes model tokens. Use `/live` for frequent automated probes and
reserve `/health` for dependency readiness checks and diagnostics.

### Invoke the local agent

In a separate terminal, from the project directory:

```bash
azd ai agent invoke --local "Hi"
```

### Deploy to Foundry

Once tested locally, deploy to Microsoft Foundry:

```bash
azd deploy
```

For the full deployment guide, see [Deploy a hosted agent](https://learn.microsoft.com/en-us/azure/foundry/agents/how-to/deploy-hosted-agent).

### Invoke the deployed agent

```bash
azd ai agent invoke "Hi"
```

## Option 2: VS Code (Foundry Toolkit)

### Prerequisites

1. **VS Code** with the **[Foundry Toolkit](https://marketplace.visualstudio.com/items?itemName=ms-windows-ai-studio.windows-ai-studio)** extension installed.
2. For debugging Python in VS Code, install the **[Python](https://marketplace.visualstudio.com/items?itemName=ms-python.python)** extension pack.
3. **Python 3.13 or later** and [uv](https://docs.astral.sh/uv/getting-started/installation/) installed outside the project virtual environment.

### Set up the Python virtual environment

- Create and synchronize the locked environment:

  ```bash
   cd src/orchestrator
   uv sync --frozen
  ```
- Open the Command Palette (`Ctrl+Shift+P`), run **Python: Select Interpreter**, and select the `.venv` created by uv.

### Run and debug the agent

Press **F5** to start the agent. The agent starts and the **Agent Inspector** opens automatically. Chat with the agent in the Inspector.

### Or run manually, then open the Inspector

1. Set the required environment variables and sign in to Azure with the Azure CLI (`az login`).
2. Start the agent: `uv run --no-sync python main.py` (listens on `http://localhost:8088`).
3. Command Palette (`Ctrl+Shift+P`) → **Foundry Toolkit: Open Agent Inspector**, then send a message to test.

### Deploy to Foundry

1. Open the Command Palette (`Ctrl+Shift+P`) and run **Foundry Toolkit: Deploy Hosted Agent**. The extension opens a **Deploy Hosted Agent** wizard and reads `agent.yaml` to auto-populate settings.
2. If prompted, complete **Foundry Project Setup** to select subscription and project.
3. On the **Basics** tab, choose deployment method (**Code** or **Container**) and confirm the agent name.
4. On **Review + Deploy**, confirm runtime details, pick **CPU and Memory** size, and click **Deploy**.
5. After deployment, invoke the agent in the Agent Playground and stream live logs from the **Logs** tab.

## Next steps

- [Quickstart: Create a hosted agent](https://learn.microsoft.com/en-us/azure/foundry/agents/quickstarts/quickstart-hosted-agent) — end-to-end walkthrough using `azd`
- [Tool catalog](https://learn.microsoft.com/en-us/azure/foundry/agents/concepts/tool-catalog) — browse available tools to extend your agent (Bing Search, Azure AI Search, file search, code interpreter, and more)
- [Manage hosted agents](https://learn.microsoft.com/en-us/azure/foundry/agents/how-to/manage-hosted-agent) — monitor and manage deployed agents
- [Add tools to your agent](../02-tools/) — sample with local tool functions
- [Use Foundry Toolbox](../04-foundry-toolbox/) — sample with Azure Foundry Toolbox integration
