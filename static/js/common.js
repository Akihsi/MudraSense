// Helpers shared by the page scripts.

// Escape text before putting it into innerHTML.
function esc(value) {
    const div = document.createElement("div");
    div.textContent = String(value);
    return div.innerHTML;
}

// Confidence is the model's own estimate (0-1) for its prediction. It is not a
// measured accuracy, so the UI calls it "confidence".
function pct(confidence, digits = 1) {
    return (confidence * 100).toFixed(digits);
}

// Call the API. Resolves to { ok, data }; `data` is the parsed JSON body, or
// {error} if the server or the network failed.
async function callApi(url, options) {
    try {
        const res = await fetch(url, options);
        let data;
        try {
            data = await res.json();
        } catch (_) {
            data = { error: `Unexpected response from the server (${res.status}).` };
        }
        return { ok: res.ok, data };
    } catch (_) {
        return { ok: false, data: { error: "Could not reach the server." } };
    }
}

function postJson(url, body) {
    return callApi(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
}

function errorBox(message) {
    return `<div class="alert alert-danger mb-0">${esc(message)}</div>`;
}
