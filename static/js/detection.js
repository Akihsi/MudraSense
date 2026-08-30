// -------------------------------------------
// INITIALIZE DROPDOWN & UI HANDLERS
// -------------------------------------------
// Fixed: Using correct HTML element ID ("danceFormSelect")
const danceSelect = document.getElementById("danceFormSelect");

// -------------------------------------------
// LIVE CAMERA DETECTION & UI CONTROLS
// -------------------------------------------
let liveCam = document.getElementById("liveCam");
let liveResults = document.getElementById("liveResults");
let liveStatusBadge = document.getElementById("liveStatusBadge");
let camPlaceholder = document.getElementById("camPlaceholder");
let liveInterval = null;
let sendingFrame = false;

// Start Live Stream
document.getElementById("startLive").onclick = async () => {
    if (!danceSelect || !danceSelect.value || danceSelect.disabled) {
        return alert("Please select a target dance form first.");
    }

    try {
        if (!liveCam.srcObject) {
            let stream = await navigator.mediaDevices.getUserMedia({ video: true });
            liveCam.srcObject = stream;
            camPlaceholder.classList.add("hidden");
        }

        if (!liveInterval) {
            liveInterval = setInterval(sendFrame, 500); // 2 FPS
            
            // Update Status Badge UI
            liveStatusBadge.className = "badge rounded-pill bg-live-active fs-6 px-3 py-2 text-white";
            liveStatusBadge.innerHTML = `<i class="bi bi-broadcast me-1"></i> Live Stream Active`;
        }
    } catch (err) {
        alert("Camera access denied or unavailable.");
        console.error("Camera error:", err);
    }
};

// Stop Live Stream
document.getElementById("stopLive").onclick = () => {
    if (liveInterval) {
        clearInterval(liveInterval);
        liveInterval = null;
    }

    if (liveCam.srcObject) {
        liveCam.srcObject.getTracks().forEach(t => t.stop());
        liveCam.srcObject = null;
    }

    // Reset UI Elements
    camPlaceholder.classList.remove("hidden");
    liveStatusBadge.className = "badge rounded-pill bg-secondary fs-6 px-3 py-2";
    liveStatusBadge.innerHTML = `<i class="bi bi-circle-fill me-1 small"></i> Offline`;

    liveResults.innerHTML = `
        <div class="empty-state text-muted">
            <i class="bi bi-pause-circle fs-2 d-block mb-1"></i>
            <span>Stream stopped</span>
        </div>
    `;
};

// Frame Sender with Progress Indicator
async function sendFrame() {
    if (!liveCam.videoWidth || sendingFrame) return;
    sendingFrame = true;

    let canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = Math.floor(320 * liveCam.videoHeight / liveCam.videoWidth);

    canvas.getContext("2d").drawImage(liveCam, 0, 0, canvas.width, canvas.height);
    let frame = canvas.toDataURL("image/jpeg");

    try {
        let res = await fetch("/api/live", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ dance: danceSelect.value, frame })
        });

        let data = await res.json();
        let top = data.length ? data[0] : null;

        if (top) {
            let percent = (top.confidence * 100).toFixed(1);
            liveResults.innerHTML = `
                <div class="result-badge-label mb-1">${top.label}</div>
                <div class="text-primary fw-semibold fs-6 mb-2">${percent}% Match</div>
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

    } catch (e) {
        console.error("Live error:", e);
    }

    sendingFrame = false;
}

// -------------------------------------------
// IMAGE DETECTION HANDLER
// -------------------------------------------
document.getElementById("detectImg").onclick = () => {
    let file = document.getElementById("imgInput").files[0];
    if (!file) return alert("Please select an image file first.");
    if (!danceSelect || !danceSelect.value || danceSelect.disabled) {
        return alert("Please select a target dance form first.");
    }

    let reader = new FileReader();

    reader.onload = async () => {
        document.getElementById("imgPreview").innerHTML =
            `<img src="${reader.result}" class="img-fluid border shadow-sm rounded-3">`;

        let res = await fetch("/api/image", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                dance: danceSelect.value,
                image: reader.result
            })
        });

        let data = await res.json();
        let out = document.getElementById("imgResults");
        
        if (!data.length) {
            out.innerHTML = `<div class="alert alert-warning mb-0">No mudra detected in image.</div>`;
            return;
        }

        let top = data[0];
        let percent = (top.confidence * 100).toFixed(1);
        out.innerHTML = `
            <div class="alert alert-success d-flex align-items-center justify-content-between mb-0">
                <div>
                    <strong class="fs-5">${top.label}</strong>
                    <div class="small text-muted">Detected Mudra</div>
                </div>
                <span class="badge bg-success fs-6">${percent}%</span>
            </div>
        `;
    };

    reader.readAsDataURL(file);
};

// -------------------------------------------
// VIDEO TIMELINE DETECTION HANDLER
// -------------------------------------------
document.getElementById("detectVideo").onclick = async () => {
    let file = document.getElementById("videoInput").files[0];
    if (!file) return alert("Please select a video file first.");
    if (!danceSelect || !danceSelect.value || danceSelect.disabled) {
        return alert("Please select a target dance form first.");
    }

    let out = document.getElementById("videoResults");
    out.innerHTML = `
        <div class="text-center py-4 text-muted">
            <div class="spinner-border text-success mb-2" role="status"></div>
            <div>Processing video keyframes...</div>
        </div>
    `;

    let form = new FormData();
    form.append("file", file);
    form.append("dance", danceSelect.value);

    try {
        let res = await fetch("/api/video", {
            method: "POST",
            body: form
        });

        let data = await res.json();
        out.innerHTML = "";

        if (!data.length) {
            out.innerHTML = `<div class="alert alert-warning mb-0">No detections found in video sequence.</div>`;
            return;
        }

        data.forEach(item => {
            let mudra = item.mudra;
            out.innerHTML += `
                <div class="video-detect-box mb-2 p-2 border rounded d-flex align-items-center justify-content-between">
                    <img src="${item.frame}" class="video-thumb" style="width: 60px; height: 60px; object-fit: cover; border-radius: 6px;">
                    <div class="video-detect-info px-2 flex-grow-1">
                        <div>
                            <span class="badge bg-light text-dark border mb-1">${item.time.toFixed(1)}s</span>
                            ${mudra ? `<div class="fw-bold text-dark">${mudra.label}</div>` : `<div class="text-muted small">No detection</div>`}
                        </div>
                    </div>
                    ${mudra ? `
                        <div class="d-flex align-items-center gap-2">
                            <span class="badge bg-primary">${(mudra.confidence * 100).toFixed(0)}%</span>
                            ${item.mudra_image ? `<img src="${item.mudra_image}" class="mudra-thumb" style="width: 40px; height: 40px; object-fit: cover;">` : ''}
                        </div>
                    ` : ''}
                </div>
            `;
        });
    } catch(e) {
        out.innerHTML = `<div class="alert alert-danger mb-0">Error processing video file.</div>`;
    }
};