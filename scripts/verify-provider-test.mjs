import http from "node:http";
import { testProvider, listProviderModels } from "../dist-electron/main/provider-test.js";

const server = http.createServer((request, response) => {
  if (request.headers.authorization !== "Bearer sk-local-provider-test") {
    response.writeHead(401, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: "unauthorized" }));
    return;
  }
  if (request.url === "/v1/models") {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ data: [{ id: "local-model", display_name: "Local Model" }] }));
    return;
  }
  if (request.url === "/v1/responses") {
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.write("event: response.completed\n");
    response.write("data: {\"id\":\"resp-local\",\"status\":\"completed\"}\n\n");
    response.end();
    return;
  }
  response.writeHead(404);
  response.end();
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
try {
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}/v1`;
  const models = await listProviderModels({ baseUrl, apiKey: "sk-local-provider-test" });
  assert(models.ok && models.models.some((model) => model.id === "local-model"), "model list should parse the Responses-compatible model response");
  const test = await testProvider({ baseUrl, apiKey: "sk-local-provider-test", model: "local-model" });
  assert(test.ok && test.testedModelsEndpoint && test.testedResponsesEndpoint, "provider test should verify models and Responses endpoints");
  const unauthorized = await listProviderModels({ baseUrl, apiKey: "wrong" });
  assert(unauthorized.status === "auth_failed", "provider auth failures should be reported");
  console.log("Provider test verification passed.");
} finally {
  await new Promise((resolve) => server.close(resolve));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
