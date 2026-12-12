document.addEventListener("DOMContentLoaded", () => {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const projectsList = document.getElementById("projects-list");
  const mediaList = document.getElementById("media-list");
  const giscusOrigin = "https://giscus.app";
  const giscusSessionKey = "giscus-session";
  const giscusFrames = [];
  let slideTimer;
  let slides = [];
  let activeSlide = 0;
  let giscusPageUrl = "";
  let giscusSession = "";

  if (window.netlifyIdentity) {
    window.netlifyIdentity.on("init", (user) => {
      if (!user) {
        window.netlifyIdentity.on("login", () => {
          window.location.href = "/admin/";
        });
      }
    });
  }

  function makeElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function safeUrl(value, allowMailto) {
    if (typeof value !== "string" || !value.trim()) return "";
    try {
      const url = new URL(value.trim(), document.baseURI);
      if (url.protocol === "https:" || url.protocol === "http:") return url.href;
      if (allowMailto && url.protocol === "mailto:") return url.href;
    } catch (error) {
      console.warn("Ignoring an invalid portfolio link:", value);
    }
    return "";
  }

  function safeImageUrl(value) {
    return safeUrl(value, false);
  }

  function addImage(container, source, alt, className) {
    const url = safeImageUrl(source);
    if (!url) return null;
    const image = makeElement("img", className);
    image.src = url;
    image.alt = typeof alt === "string" ? alt : "";
    image.loading = "lazy";
    image.decoding = "async";
    container.append(image);
    return image;
  }

  function initializeGiscus() {
    const pageUrl = new URL(window.location.href);
    giscusSession = pageUrl.searchParams.get("giscus") || "";
    const savedSession = localStorage.getItem(giscusSessionKey);
    pageUrl.searchParams.delete("giscus");
    pageUrl.hash = "";
    giscusPageUrl = pageUrl.toString();

    if (giscusSession) {
      localStorage.setItem(giscusSessionKey, JSON.stringify(giscusSession));
      history.replaceState(undefined, document.title, giscusPageUrl);
    } else if (savedSession) {
      try {
        const parsedSession = JSON.parse(savedSession);
        if (typeof parsedSession === "string") giscusSession = parsedSession;
        else {
          localStorage.removeItem(giscusSessionKey);
          console.warn("[giscus] Invalid session cleared.");
        }
      } catch (error) {
        localStorage.removeItem(giscusSessionKey);
        console.warn("[giscus] Invalid session cleared:", error);
      }
    }

    window.addEventListener("message", handleGiscusMessage);
  }

  function clearGiscusSession() {
    localStorage.removeItem(giscusSessionKey);
    giscusSession = "";
    giscusFrames.forEach((frame) => {
      const frameUrl = new URL(frame.src);
      frameUrl.searchParams.delete("session");
      frame.src = frameUrl.toString();
    });
  }

  function handleGiscusMessage(event) {
    if (event.origin !== giscusOrigin) return;
    const data = event.data;
    if (!data || typeof data !== "object" || !data.giscus || typeof data.giscus !== "object") return;

    const frame = giscusFrames.find((item) => item.contentWindow === event.source);
    if (!frame) return;

    const message = data.giscus;
    if (typeof message.resizeHeight === "number") {
      frame.style.height = `${message.resizeHeight}px`;
    }
    if (message.signOut) {
      clearGiscusSession();
      return;
    }
    if (!message.error) return;
    if (typeof message.error !== "string") {
      console.error("[giscus] Widget returned an invalid error message:", message.error);
      return;
    }

    if (
      message.error.includes("Bad credentials") ||
      message.error.includes("Invalid state value") ||
      message.error.includes("State has expired")
    ) {
      if (localStorage.getItem(giscusSessionKey) !== null) {
        console.warn("[giscus] Invalid session cleared:", message.error);
        clearGiscusSession();
      } else {
        console.error("[giscus] Authentication failed:", message.error);
      }
    } else if (message.error.includes("Discussion not found")) {
      console.warn("[giscus] Discussion not found; it will be created on the first comment or reaction.");
    } else {
      console.error("[giscus] Widget error:", message.error);
    }
  }

  function ensureGiscusStyles() {
    if (document.getElementById("giscus-css")) return;
    const stylesheet = document.createElement("link");
    stylesheet.id = "giscus-css";
    stylesheet.rel = "stylesheet";
    stylesheet.href = `${giscusOrigin}/default.css`;
    document.head.prepend(stylesheet);
  }

  function createGiscusFrame(settings, term) {
    const description = document.querySelector('meta[name="description"]');
    const backLink = document.querySelector('meta[name="giscus:backlink"]');
    const parameters = new URLSearchParams({
      origin: giscusPageUrl,
      session: giscusSession,
      theme: "light",
      reactionsEnabled: "1",
      emitMetadata: "0",
      inputPosition: "top",
      repo: settings.repo,
      repoId: settings.repoId,
      category: settings.category || "General",
      categoryId: settings.categoryId,
      strict: "1",
      description: description ? description.content : "",
      backLink: backLink ? backLink.content : giscusPageUrl,
      term
    });
    const iframe = document.createElement("iframe");
    iframe.className = "giscus-frame giscus-frame--loading";
    iframe.title = "Comments";
    iframe.scrolling = "no";
    iframe.allow = "clipboard-write";
    iframe.src = `${giscusOrigin}/en/widget?${parameters}`;
    iframe.style.opacity = "0";
    iframe.addEventListener("load", () => {
      iframe.style.removeProperty("opacity");
      iframe.classList.remove("giscus-frame--loading");
    });
    giscusFrames.push(iframe);
    return iframe;
  }

  function addComments(container, settings, term) {
    const comments = makeElement("div", "comments");
    const heading = makeElement("h4", "comments-heading", "Comments");
    comments.append(heading);

    if (!settings.repo || !settings.repoId || !settings.categoryId) {
      const notice = makeElement(
        "p",
        "comments-notice",
        "Comments will be available after Giscus is configured in Site Admin → Comments."
      );
      comments.append(notice);
      container.append(comments);
      return;
    }

    ensureGiscusStyles();
    const frame = makeElement("div", "giscus");
    frame.append(createGiscusFrame(settings, term));
    comments.append(frame);
    container.append(comments);
  }

  function renderLinks(container, item) {
    const links = [];
    if (item.primaryUrl) {
      links.push([item.primaryText || "View project", item.primaryUrl, "project-link-primary"]);
    }
    if (item.secondaryUrl) {
      links.push([item.secondaryText || "Source", item.secondaryUrl, "project-link-secondary"]);
    }
    if (!links.length) return;

    const linksContainer = makeElement("div", "project-links");
    links.forEach(([label, target, style]) => {
      const url = safeUrl(target, false);
      if (!url) return;
      const link = makeElement("a", `project-link ${style}`);
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.append(document.createTextNode(label), document.createTextNode(" ↗"));
      linksContainer.append(link);
    });
    if (linksContainer.childElementCount) container.append(linksContainer);
  }

  function renderProject(project, settings) {
    const card = makeElement("article", "project");
    const cover = safeImageUrl(project.cover);
    if (cover) addImage(card, cover, project.coverAlt || project.title, "project-cover");

    const body = makeElement("div", "project-body");
    body.append(makeElement("h3", "", project.title || "Untitled project"));
    body.append(makeElement("p", "", project.description || ""));
    renderLinks(body, project);
    const comments = makeElement("div", "project-comments");
    addComments(comments, settings, `project:${project.slug}`);
    body.append(comments);
    card.append(body);
    return card;
  }

  function renderMedia(item, settings) {
    const card = makeElement("article", "media-card");
    addImage(card, item.image, item.alt || item.title || "Portfolio media");

    const body = makeElement("div", "media-card-body");
    body.append(makeElement("h3", "", item.title || "Untitled media"));
    if (item.caption) body.append(makeElement("p", "", item.caption));
    const comments = makeElement("div", "media-comments");
    addComments(comments, settings, `media:${item.slug}`);
    body.append(comments);
    card.append(body);
    return card;
  }

  function renderContact(contact) {
    document.getElementById("contact-title").textContent = contact.title || "Let’s Connect";
    document.getElementById("contact-intro").textContent = contact.intro || "";
    const actions = document.getElementById("contact-actions");
    const items = [
      ["Email", contact.email, safeUrl(`mailto:${contact.email || ""}`, true)],
      ["WhatsApp", contact.whatsappLabel, safeUrl(contact.whatsappUrl, false)],
      ["LinkedIn", contact.linkedinLabel, safeUrl(contact.linkedinUrl, false)]
    ];

    actions.replaceChildren();
    items.forEach(([label, value, url]) => {
      if (!value || !url) return;
      const link = makeElement("a", "contact-action");
      link.href = url;
      if (url.startsWith("http:") || url.startsWith("https:")) {
        link.target = "_blank";
        link.rel = "noopener noreferrer";
      }
      link.append(
        makeElement("span", "contact-label", label),
        makeElement("span", "contact-value", value),
        makeElement("span", "contact-arrow", "↗")
      );
      link.lastElementChild.setAttribute("aria-hidden", "true");
      actions.append(link);
    });
  }

  function renderSiteSettings(settings) {
    const siteName = settings.siteName || "Portfolio";
    const brandLink = document.getElementById("site-name");
    const profileUrl = safeUrl(settings.profileUrl, false);

    brandLink.textContent = siteName;
    if (profileUrl) brandLink.href = profileUrl;
    else brandLink.removeAttribute("href");
    document.getElementById("hero-eyebrow").textContent = `${siteName} · Portfolio`;
    document.getElementById("page-title").textContent = settings.pageTitle || `${siteName} | Portfolio`;
    document.getElementById("meta-description").content = settings.description || "";
    document.getElementById("footer-text").textContent = settings.footerText || "";
  }

  function showSlide(index) {
    if (!slides.length) return;
    activeSlide = (index + slides.length) % slides.length;
    const image = document.getElementById("hero-image");
    const slide = slides[activeSlide];
    image.classList.add("is-changing");
    image.src = safeImageUrl(slide.image);
    image.alt = slide.alt || "Featured portfolio cover";

    document.querySelectorAll(".carousel-dot").forEach((dot, dotIndex) => {
      dot.setAttribute("aria-current", String(dotIndex === activeSlide));
    });
    window.setTimeout(() => image.classList.remove("is-changing"), 100);
  }

  function startSlideshow() {
    window.clearInterval(slideTimer);
    if (slides.length < 2 || reducedMotion || document.hidden) return;
    slideTimer = window.setInterval(() => showSlide(activeSlide + 1), 6000);
  }

  function renderSlideshow(home) {
    document.getElementById("hero-headline").textContent = home.heroHeadline || "";
    document.getElementById("hero-intro").textContent = home.heroIntro || "";
    slides = Array.isArray(home.slides)
      ? home.slides.filter((slide) => slide && safeImageUrl(slide.image))
      : [];

    const dots = document.getElementById("carousel-dots");
    dots.replaceChildren();
    slides.forEach((slide, index) => {
      const dot = makeElement("button", "carousel-dot");
      dot.type = "button";
      dot.setAttribute("aria-label", `Show cover photo ${index + 1}`);
      dot.setAttribute("aria-current", String(index === 0));
      dot.addEventListener("click", () => {
        showSlide(index);
        startSlideshow();
      });
      dots.append(dot);
    });

    const controls = document.querySelector(".carousel-controls");
    controls.hidden = slides.length < 2;
    if (slides.length) showSlide(0);

    document.getElementById("previous-slide").addEventListener("click", () => {
      showSlide(activeSlide - 1);
      startSlideshow();
    });
    document.getElementById("next-slide").addEventListener("click", () => {
      showSlide(activeSlide + 1);
      startSlideshow();
    });
    controls.addEventListener("mouseenter", () => window.clearInterval(slideTimer));
    controls.addEventListener("mouseleave", startSlideshow);
    controls.addEventListener("focusin", () => window.clearInterval(slideTimer));
    controls.addEventListener("focusout", (event) => {
      if (!controls.contains(event.relatedTarget)) startSlideshow();
    });
    startSlideshow();
  }

  async function loadJson(path) {
    const response = await fetch(path);
    if (!response.ok) throw new Error(`Could not load ${path} (${response.status})`);
    return response.json();
  }

  async function loadPortfolio() {
    const [site, home, about, projectsData, mediaData, contact, comments] = await Promise.all([
      loadJson("data/site.json"),
      loadJson("data/home.json"),
      loadJson("data/about.json"),
      loadJson("data/projects.json"),
      loadJson("data/media.json"),
      loadJson("data/contact.json"),
      loadJson("data/comments.json")
    ]);

    renderSiteSettings(site);
    renderSlideshow(home);
    document.getElementById("about-title").textContent = about.title || "About Me";
    document.getElementById("about-content").replaceChildren(
      ...(Array.isArray(about.paragraphs)
        ? about.paragraphs.map((paragraph) => makeElement("p", "", paragraph))
        : [])
    );
    document.getElementById("projects-title").textContent = projectsData.title || "Projects";
    document.getElementById("projects-intro").textContent = projectsData.intro || "";
    projectsList.replaceChildren(
      ...(Array.isArray(projectsData.projects)
        ? projectsData.projects.map((project) => renderProject(project, comments))
        : [])
    );
    document.getElementById("media-title").textContent = mediaData.title || "Media";
    document.getElementById("media-intro").textContent = mediaData.intro || "";
    mediaList.replaceChildren(
      ...(Array.isArray(mediaData.items)
        ? mediaData.items.map((item) => renderMedia(item, comments))
        : [])
    );
    renderContact(contact);
    document.getElementById("current-year").textContent = new Date().getFullYear();
  }

  document.addEventListener("visibilitychange", startSlideshow);

  initializeGiscus();
  loadPortfolio().catch((error) => {
    console.error("Failed to load portfolio content:", error);
    projectsList.replaceChildren(makeElement("p", "content-error", "Projects could not be loaded. Please try again later."));
    mediaList.replaceChildren(makeElement("p", "content-error", "Media could not be loaded. Please try again later."));
  });
});
