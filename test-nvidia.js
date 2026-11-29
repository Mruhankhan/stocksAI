
require("dotenv").config();

const models = [
  "moonshotai/kimi-k3.1-pro",
  "nvidia/nemotron-3.5-lightning-30b-a3b"
];

async function test() {
  for (const model of models) {
    console.log("\nTesting:", model);

    const response = await fetch(
      "https://integrate.api.nvidia.com/v1/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.NVIDIA_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "user", content: "Reply with OK" }
          ],
          max_tokens: 20
        })
      }
    );

    console.log("HTTP STATUS:", response.status);
    console.log("RESPONSE:", await response.text());
  }
}

test().catch(console.error);
