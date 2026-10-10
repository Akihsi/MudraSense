// Digital Mudra Archive: loads the mudras from /api/archive and filters them in the browser.
(function () {
    const grid = document.getElementById("archiveGrid");
    const searchInput = document.getElementById("mudraSearchInput");
    const filterSelect = document.getElementById("danceFilterSelect");

    let mudras = [];

    function notice(icon, title, text) {
        grid.innerHTML = "";
        const box = document.createElement("div");
        box.className = "no-results-box w-100 py-5 text-center";
        box.innerHTML = `<i class="bi ${icon} text-muted fs-1 mb-2 d-block"></i>
            <h5 class="text-secondary fw-semibold"></h5>
            <p class="text-muted small mb-0"></p>`;
        box.querySelector("h5").textContent = title;
        box.querySelector("p").textContent = text;
        grid.appendChild(box);
    }

    function imageBlock(m) {
        const wrap = document.createElement("div");
        wrap.className = "mudra-img-container";

        const placeholder = () => {
            const ph = document.createElement("div");
            ph.className = "mudra-img mudra-img-placeholder";
            ph.innerHTML = '<i class="bi bi-hand-index"></i>';
            return ph;
        };

        if (m.image) {
            const img = document.createElement("img");
            img.className = "mudra-img";
            img.loading = "lazy";
            img.alt = m.name;
            img.src = m.image;
            img.onerror = () => img.replaceWith(placeholder());
            wrap.appendChild(img);
        } else {
            wrap.appendChild(placeholder());
        }

        const badge = document.createElement("span");
        badge.className = "badge dance-badge";
        badge.textContent = m.dance;
        wrap.appendChild(badge);
        return wrap;
    }

    function card(m) {
        const col = document.createElement("div");
        col.className = "mudra-card-wrapper";

        const inner = document.createElement("div");
        inner.className = "mudra-card h-100";
        inner.appendChild(imageBlock(m));

        const body = document.createElement("div");
        body.className = "mudra-body";
        const title = document.createElement("h5");
        title.className = "mudra-title";
        title.textContent = m.name;
        const meaning = document.createElement("p");
        meaning.className = "mudra-meaning mb-0";
        meaning.textContent = m.meaning;
        body.append(title, meaning);

        inner.appendChild(body);
        col.appendChild(inner);
        return col;
    }

    function render(list) {
        if (!list.length) {
            notice("bi-search", "No mudras found matching your criteria",
                "Try searching for a different keyword or resetting your filters.");
            return;
        }
        grid.replaceChildren(...list.map(card));
    }

    function applyFilters() {
        const query = searchInput.value.toLowerCase().trim();
        const dance = filterSelect.value;
        render(mudras.filter(m =>
            (dance === "ALL" || m.dance === dance) &&
            (m.name.toLowerCase().includes(query) || m.meaning.toLowerCase().includes(query))
        ));
    }

    async function load() {
        notice("bi-hourglass-split", "Loading the archive...", "");
        try {
            const res = await fetch("/api/archive");
            if (!res.ok) throw new Error("HTTP " + res.status);
            const data = await res.json();
            mudras = data.map(r => ({
                dance: r.Dance,
                name: r.Mudra,
                meaning: r.Meaning,
                image: r.Image || "",
            }));
        } catch (err) {
            console.error("Archive error:", err);
            notice("bi-exclamation-triangle", "Could not load the archive",
                "Check that the server is running and data/mudra_library.xlsx exists.");
            return;
        }
        if (!mudras.length) {
            notice("bi-inbox", "The archive is empty", "Add rows to data/mudra_library.xlsx and restart the app.");
            return;
        }
        applyFilters();
    }

    searchInput.addEventListener("input", applyFilters);
    filterSelect.addEventListener("change", applyFilters);
    load();
})();
