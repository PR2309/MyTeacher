const elements = {
    copyAllBtn: document.getElementById("copyAllBtn"),
    extractBtn: document.getElementById("extractBtn"),
    filters: document.getElementById("filters"),
    pageHint: document.getElementById("pageHint"),
    pageHost: document.getElementById("pageHost"),
    results: document.getElementById("results"),
    totalCount: document.getElementById("totalCount"),
};

let allItems = [];
let activeFilter = "all";

elements.extractBtn.addEventListener("click", scanActiveTab);
elements.copyAllBtn.addEventListener("click", copyVisibleLinks);
elements.filters.addEventListener("click", (event) => {
    const button = event.target.closest("[data-filter]");
    if (!button) return;

    activeFilter = button.dataset.filter;
    document.querySelectorAll(".filter").forEach((filterButton) => {
        filterButton.classList.toggle("active", filterButton === button);
    });
    renderResults();
});

elements.results.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;

    const item = allItems.find((entry) => entry.id === button.dataset.id);
    if (!item) return;

    if (button.dataset.action === "copy") {
        await writeClipboard(item.url);
        flashButton(button, "Copied");
        return;
    }

    if (button.dataset.action === "download") {
        downloadItem(item, button);
    }
});

async function scanActiveTab() {
    setLoading(true);
    setStatus("Scanning page", "Looking through links, media tags, embeds, and source sets.");

    try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (!tab?.id) throw new Error("No active browser tab was found.");

        updatePageInfo(tab.url, tab.title);

        const [execution] = await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            func: scanPageForFiles,
        });

        allItems = normalizeItems(execution?.result || []);
        elements.totalCount.textContent = String(allItems.length);
        elements.copyAllBtn.disabled = allItems.length === 0;
        renderResults();
    } catch (error) {
        allItems = [];
        elements.totalCount.textContent = "0";
        elements.copyAllBtn.disabled = true;
        setStatus("Scan failed", friendlyError(error));
    } finally {
        setLoading(false);
    }
}

function scanPageForFiles() {
    const typeMap = {
        audio: ["aac", "aif", "aiff", "flac", "m4a", "mid", "midi", "mp3", "oga", "ogg", "opus", "wav", "weba", "wma"],
        video: ["3gp", "avi", "flv", "m4v", "mkv", "mov", "mp4", "mpeg", "mpg", "ogv", "ts", "webm", "wmv"],
        image: ["apng", "avif", "bmp", "gif", "ico", "jpeg", "jpg", "png", "svg", "tif", "tiff", "webp"],
        document: ["csv", "doc", "docx", "epub", "json", "log", "md", "pdf", "ppt", "pptx", "rtf", "srt", "txt", "vtt", "xls", "xlsx", "xml", "zip"],
    };

    const mimeHints = [
        [/^audio\//i, "audio"],
        [/^video\//i, "video"],
        [/^image\//i, "image"],
        [/(pdf|text|json|xml|csv|zip|word|excel|powerpoint|subtitle)/i, "document"],
    ];

    const items = new Map();

    const toAbsoluteUrl = (value) => {
        if (!value || value.startsWith("javascript:") || value.startsWith("mailto:") || value.startsWith("tel:") || value.startsWith("data:")) return "";
        try {
            return new URL(value, document.baseURI).href;
        } catch {
            return "";
        }
    };

    const extensionFromUrl = (url) => {
        try {
            const pathname = decodeURIComponent(new URL(url).pathname);
            const fileName = pathname.split("/").pop() || "";
            const match = fileName.match(/\.([a-z0-9]{1,8})$/i);
            return match ? match[1].toLowerCase() : "";
        } catch {
            return "";
        }
    };

    const typeFrom = (url, mimeType = "") => {
        const extension = extensionFromUrl(url);
        for (const [type, extensions] of Object.entries(typeMap)) {
            if (extensions.includes(extension)) return type;
        }
        const mimeMatch = mimeHints.find(([pattern]) => pattern.test(mimeType));
        return mimeMatch ? mimeMatch[1] : "other";
    };

    const nameFrom = (url, element, fallback = "") => {
        const labeledBy = element?.getAttribute?.("aria-label") || element?.getAttribute?.("title") || element?.getAttribute?.("alt");
        const downloadName = element?.getAttribute?.("download");
        const linkText = element?.textContent?.replace(/\s+/g, " ").trim();

        if (downloadName && downloadName !== "true") return downloadName;
        if (labeledBy) return labeledBy.trim();
        if (linkText && linkText.length <= 90) return linkText;
        if (fallback) return fallback;

        try {
            const pathname = decodeURIComponent(new URL(url).pathname);
            return pathname.split("/").filter(Boolean).pop() || new URL(url).hostname;
        } catch {
            return "Untitled file";
        }
    };

    const addItem = (rawUrl, element, source, fallbackName = "", forcedType = "") => {
        const url = toAbsoluteUrl(rawUrl);
        if (!url || url.startsWith("blob:")) return;

        const mimeType = element?.getAttribute?.("type") || "";
        const type = forcedType || typeFrom(url, mimeType);
        const extension = extensionFromUrl(url);
        const shouldKeep =
            type !== "other" ||
            element?.hasAttribute?.("download") ||
            ["audio", "video", "img", "source", "picture", "embed", "object"].includes(element?.tagName?.toLowerCase());

        if (!shouldKeep || items.has(url)) return;

        items.set(url, {
            extension,
            name: nameFrom(url, element, fallbackName),
            source,
            type,
            url,
        });
    };

    const parseSrcset = (srcset) => {
        if (!srcset) return [];
        return srcset
            .split(",")
            .map((entry) => entry.trim().split(/\s+/)[0])
            .filter(Boolean);
    };

    document.querySelectorAll("a[href]").forEach((link) => {
        addItem(link.getAttribute("href"), link, "link");
    });

    document.querySelectorAll("link[href]").forEach((link) => {
        addItem(link.getAttribute("href"), link, "link");
    });

    document.querySelectorAll("img[src], audio[src], video[src], source[src], embed[src], iframe[src]").forEach((element) => {
        const tag = element.tagName.toLowerCase();
        const forcedType = tag === "img" ? "image" : "";
        addItem(element.getAttribute("src"), element, tag, "", forcedType);
    });

    document.querySelectorAll("video[poster]").forEach((element) => {
        addItem(element.getAttribute("poster"), element, "poster", "", "image");
    });

    document.querySelectorAll("img[srcset], source[srcset]").forEach((element) => {
        parseSrcset(element.getAttribute("srcset")).forEach((url) => {
            addItem(url, element, "srcset", "", element.tagName.toLowerCase() === "img" ? "image" : "");
        });
    });

    document.querySelectorAll("video, audio").forEach((element) => {
        if (element.currentSrc) addItem(element.currentSrc, element, "currentSrc", "", element.tagName.toLowerCase());
        element.querySelectorAll("source[src]").forEach((source) => {
            addItem(source.getAttribute("src"), source, "source", "", element.tagName.toLowerCase());
        });
    });

    document.querySelectorAll("object[data]").forEach((element) => {
        addItem(element.getAttribute("data"), element, "object");
    });

    document.querySelectorAll("[style*='url(']").forEach((element) => {
        Array.from(element.getAttribute("style").matchAll(/url\((['"]?)(.*?)\1\)/gi)).forEach((match) => {
            addItem(match[2], element, "style");
        });
    });

    document.querySelectorAll("meta[property='og:image'], meta[property='og:video'], meta[property='og:audio'], meta[name='twitter:image']").forEach((meta) => {
        addItem(meta.getAttribute("content"), meta, "metadata");
    });

    return Array.from(items.values());
}

function normalizeItems(items) {
    return items
        .map((item, index) => ({
            ...item,
            extension: item.extension || "file",
            id: `item-${index}`,
            name: item.name || "Untitled file",
            type: item.type || "other",
        }))
        .sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
}

function renderResults() {
    const visibleItems = getVisibleItems();

    if (allItems.length === 0) {
        setStatus("No files found", "This page did not expose direct media or document URLs.");
        return;
    }

    if (visibleItems.length === 0) {
        setStatus("Nothing in this filter", "Choose another type to see the extracted files.");
        return;
    }

    const grouped = groupByType(visibleItems);
    elements.results.replaceChildren(...Object.entries(grouped).map(([type, items]) => createGroup(type, items)));
}

function createGroup(type, items) {
    const group = document.createElement("section");
    group.className = "result-group";

    const heading = document.createElement("div");
    heading.className = "group-heading";
    heading.innerHTML = `<h2>${labelForType(type)}</h2><span>${items.length}</span>`;
    group.append(heading);

    items.forEach((item) => group.append(createItem(item)));
    return group;
}

function createItem(item) {
    const row = document.createElement("article");
    row.className = "result-item";

    const meta = document.createElement("div");
    meta.className = "item-meta";

    const title = document.createElement("a");
    title.className = "item-title";
    title.href = item.url;
    title.target = "_blank";
    title.rel = "noreferrer";
    title.textContent = item.name;

    const details = document.createElement("div");
    details.className = "item-details";
    details.textContent = `${item.extension.toUpperCase()} - ${item.source} - ${shortUrl(item.url)}`;

    meta.append(title, details);

    const actions = document.createElement("div");
    actions.className = "item-actions";
    actions.append(actionButton("copy", item.id, "Copy"), actionButton("download", item.id, "Download"));

    row.append(typeBadge(item.type), meta, actions);
    return row;
}

function typeBadge(type) {
    const badge = document.createElement("span");
    badge.className = `type-badge ${type}`;
    badge.textContent = labelForType(type).slice(0, 3);
    return badge;
}

function actionButton(action, id, label) {
    const button = document.createElement("button");
    button.className = "icon-btn";
    button.type = "button";
    button.dataset.action = action;
    button.dataset.id = id;
    button.textContent = label;
    return button;
}

function getVisibleItems() {
    return activeFilter === "all" ? allItems : allItems.filter((item) => item.type === activeFilter);
}

function groupByType(items) {
    return items.reduce((groups, item) => {
        groups[item.type] ||= [];
        groups[item.type].push(item);
        return groups;
    }, {});
}

function labelForType(type) {
    return {
        audio: "Audio",
        document: "Documents",
        image: "Images",
        other: "Other",
        video: "Video",
    }[type] || "Other";
}

function shortUrl(url) {
    try {
        const parsed = new URL(url);
        const path = decodeURIComponent(parsed.pathname).replace(/^\/+/, "");
        return `${parsed.hostname}/${path}`.replace(/\/$/, "");
    } catch {
        return url;
    }
}

async function copyVisibleLinks() {
    const links = getVisibleItems().map((item) => item.url).join("\n");
    await writeClipboard(links);
    flashButton(elements.copyAllBtn, "Copied");
}

async function writeClipboard(text) {
    await navigator.clipboard.writeText(text);
}

function downloadItem(item, button) {
    chrome.downloads.download(
        {
            filename: sanitizeFileName(item.name, item.extension),
            saveAs: false,
            url: item.url,
        },
        () => {
            if (chrome.runtime.lastError) {
                window.open(item.url, "_blank", "noreferrer");
                flashButton(button, "Opened");
                return;
            }
            flashButton(button, "Saved");
        },
    );
}

function sanitizeFileName(name, extension) {
    const clean = name.replace(/[<>:"/\\|?*\x00-\x1F]/g, "-").replace(/\s+/g, " ").trim().slice(0, 120);
    if (!clean) return `download.${extension || "file"}`;
    if (extension && !clean.toLowerCase().endsWith(`.${extension.toLowerCase()}`)) return `${clean}.${extension}`;
    return clean;
}

function updatePageInfo(url, title = "") {
    try {
        const parsed = new URL(url);
        elements.pageHost.textContent = parsed.hostname.replace(/^www\./, "");
        elements.pageHint.textContent = title || parsed.href;
    } catch {
        elements.pageHost.textContent = "Current tab";
        elements.pageHint.textContent = "Scanning the active browser tab.";
    }
}

function setLoading(isLoading) {
    elements.extractBtn.disabled = isLoading;
    elements.extractBtn.classList.toggle("loading", isLoading);
}

function setStatus(title, message) {
    elements.results.innerHTML = "";
    const status = document.createElement("div");
    status.id = "status";
    status.className = "empty-state";
    const heading = document.createElement("strong");
    heading.textContent = title;
    const detail = document.createElement("span");
    detail.textContent = message;
    status.append(heading, detail);
    elements.results.append(status);
}

function flashButton(button, text) {
    const original = button.textContent;
    button.textContent = text;
    button.disabled = true;
    window.setTimeout(() => {
        button.textContent = original;
        button.disabled = false;
    }, 1100);
}

function friendlyError(error) {
    const message = error?.message || String(error);
    if (message.includes("Cannot access")) {
        return "Chrome blocks extensions on this page. Try a normal website tab.";
    }
    if (message.includes("scripting")) {
        return "The extension needs the scripting permission in manifest.json.";
    }
    return message;
}
