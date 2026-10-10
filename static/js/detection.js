// -------------------------------------------
// SHARED HELPERS
// -------------------------------------------
const danceSelect = document.getElementById("danceFormSelect");

// Escape text before putting it into innerHTML.
function esc(value) {
    const div = document.createElement("div");
    div.textContent = String(value);
    return div.innerHTML;
}

// Confidence is the model's own estimate (0-1) for its prediction. It is not a
// measured accuracy, so the UI calls it "confidence".
function pct(confidence) {
    return (confidence * 100).toFixed(1);
}

function hasDance() {
    if (!danceSelect || !danceSelect.value || danceSelect.disabled) {
        alert("Please select a target dance form first.");
        return false;
    }
    return true;
}

// POST to the API. Resolves to { ok, data }; `data` is the parsed JSON body, or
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

// -------------------------------------------
// LIVE CAMERA DETECTION & UI CONTROLS
// -------------------------------------------
const liveCam = document.getElementById("liveCam");
const liveResults = document.getElementById("liveResults");
const liveStatusBadge = document.getElementById("liveStatusBadge");
const camPlaceholder = document.getElementById("camPlaceholder");
let liveInterval = null;
let sendingFrame = false;

document.getElementById("startLive").onclick = async () => {
    if (!hasDance()) return;

    try {
        if (!liveCam.srcObject) {
            const stream = await navigator.mediaDevices.getUserMedia({ video: true });
            liveCam.srcObject = stream;
            camPlaceholder.classList.add("hidden");
        }

        if (!liveInterval) {
            liveInterval = setInterval(sendFrame, 500); // 2 FPS

            liveStatusBadge.className = "badge rounded-pill bg-live-active fs-6 px-3 py-2 text-white";
            liveStatusBadge.innerHTML = `<i class="bi bi-broadcast me-1"></i> Live Stream Active`;
        }
    } catch (err) {
        alert("Camera access denied or unavailable.");
        console.error("Camera error:", err);
    }
};

function stopLive() {
    if (liveInterval) {
        clearInterval(liveInterval);
        liveInterval = null;
    }

    if (liveCam.srcObject) {
        liveCam.srcObject.getTracks().forEach(t => t.stop());
        liveCam.srcObject = null;
    }

    camPlaceholder.classList.remove("hidden");
    liveStatusBadge.className = "badge rounded-pill bg-secondary fs-6 px-3 py-2";
    liveStatusBadge.innerHTML = `<i class="bi bi-circle-fill me-1 small"></i> Offline`;
}

document.getElementById("stopLive").onclick = () => {
    stopLive();
    liveResults.innerHTML = `
        <div class="empty-state text-muted">
            <i class="bi bi-pause-circle fs-2 d-block mb-1"></i>
            <span>Stream stopped</span>
        </div>
    `;
};

async function sendFrame() {
    if (!liveCam.videoWidth || sendingFrame) return;
    sendingFrame = true;

    try {
        const canvas = document.createElement("canvas");
        canvas.width = 320;
        canvas.height = Math.floor(320 * liveCam.videoHeight / liveCam.videoWidth);
        canvas.getContext("2d").drawImage(liveCam, 0, 0, canvas.width, canvas.height);

        const { ok, data } = await postJson("/api/live", {
            dance: danceSelect.value,
            frame: canvas.toDataURL("image/jpeg"),
        });

        if (!ok) {
            // A server-side problem (e.g. model not loaded) will not fix itself, so stop.
            stopLive();
            liveResults.innerHTML = errorBox(data.error);
            return;
        }

        const top = data[0];
        if (top) {
            const percent = pct(top.confidence);
            liveResults.innerHTML = `
                <div class="result-badge-label mb-1">${esc(top.label)}</div>
                <div class="text-primary fw-semibold fs-6 mb-2">${percent}% confidence</div>
                <div class="confidence-progress">
                    <div class="confidence-progress-bar" style="width: ${percent}%;"></div>
                </div>
            `;
        } else {
            liveResults.innerHTML = `
                <div class="text-muted py-2">
                    <i class="bi bi-exclamation-circle d-block fs-3 mb-1"></i>
                    <span>Searching for gesture...</span>
                </div>
            `;
        }
    } finally {
        sendingFrame = false;
    }
}

// -------------------------------------------
// IMAGE DETECTION HANDLER
// -------------------------------------------
document.getElementById("detectImg").onclick = () => {
    const file = document.getElementById("imgInput").files[0];
    if (!file) return alert("Please select an image file first.");
    if (!hasDance()) return;

    const reader = new FileReader();

    reader.onload = async () => {
        document.getElementById("imgPreview").innerHTML =
            `<img src="${reader.result}" class="img-fluid border shadow-sm rounded-3">`;

        const out = document.getElementById("imgResults");
        const { ok, data } = await postJson("/api/image", {
            dance: danceSelect.value,
            image: reader.result,
        });

        if (!ok) {
            out.innerHTML = errorBox(data.error);
            return;
        }
        if (!data.length) {
            out.innerHTML = `<div class="alert alert-warning mb-0">No mudra detected in image.</div>`;
            return;
        }

        const top = data[0];
        out.innerHTML = `
            <div class="alert alert-success d-flex align-items-center justify-content-between mb-0">
                <div>
                    <strong class="fs-5">${esc(top.label)}</strong>
                    <div class="small text-muted">Detected mudra (model confidence)</div>
                </div>
                <span class="badge bg-success fs-6">${pct(top.confidence)}%</span>
            </div>
        `;
    };

    reader.readAsDataURL(file);
};

// -------------------------------------------
// VIDEO TIMELINE DETECTION HANDLER
// -------------------------------------------
document.getElementById("detectVideo").onclick = async () => {
    const file = document.getElementById("videoInput").files[0];
    if (!file) return alert("Please select a video file first.");
    if (!hasDance()) return;

    const out = document.getElementById("videoResults");
    out.innerHTML = `
        <div class="text-center py-4 text-muted">
            <div class="spinner-border text-success mb-2" role="status"></div>
            <div>Processing video keyframes...</div>
        </div>
    `;

    const form = new FormData();
    form.append("file", file);
    form.append("dance", danceSelect.value);

    const { ok, data } = await callApi("/api/video", { method: "POST", body: form });

    if (!ok) {
        out.innerHTML = errorBox(data.error);
        return;
    }
    if (!data.length) {
        out.innerHTML = `<div class="alert alert-warning mb-0">No frames could be read from this video.</div>`;
        return;
    }

    out.innerHTML = data.map(item => {
        const mudra = item.mudra;
        return `
            <div class="video-detect-box mb-2 p-2 border rounded d-flex align-items-center justify-content-between">
                <img src="${item.frame}" class="video-thumb" style="width: 60px; height: 60px; object-fit: cover; border-radius: 6px;">
                <div class="video-detect-info px-2 flex-grow-1">
                    <span class="badge bg-light text-dark border mb-1">${item.time.toFixed(1)}s</span>
                    ${mudra ? `<div class="fw-bold text-dark">${esc(mudra.label)}</div>` : `<div class="text-muted small">No detection</div>`}
                </div>
                ${mudra ? `<span class="badge bg-primary">${pct(mudra.confidence)}%</span>` : ""}
            </div>
        `;
    }).join("");
};
