document.addEventListener("DOMContentLoaded", () => {
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const projectsList = document.getElementById("projects-list");
  const mediaList = document.getElementById("media-list");
  let slideTimer;
  let slides = [];
  let activeSlide = 0;
  let commentsClient;
  let commentsClientKey = "";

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

  function getCommentsClient(settings) {
    if (!window.supabase || typeof window.supabase.createClient !== "function") {
      throw new Error("The email comments service could not be loaded. Please refresh and try again.");
    }
    if (typeof settings.supabaseUrl !== "string" || !settings.supabaseUrl.trim()) {
      throw new Error("Email comments are not configured yet. Add a Supabase Project URL in Site Admin → Comments Setup.");
    }
    if (typeof settings.supabaseAnonKey !== "string" || !settings.supabaseAnonKey.trim()) {
      throw new Error("Email comments are not configured yet. Add a Supabase public key in Site Admin → Comments Setup.");
    }

    let projectUrl;
    try {
      projectUrl = new URL(settings.supabaseUrl.trim());
    } catch (error) {
      throw new Error("Enter a valid HTTPS Supabase Project URL.");
    }
    if (projectUrl.protocol !== "https:") {
      throw new Error("The Supabase Project URL must use HTTPS.");
    }

    const anonKey = settings.supabaseAnonKey.trim();
    const clientKey = `${projectUrl.origin}:${anonKey}`;
    if (!commentsClient || commentsClientKey !== clientKey) {
      commentsClient = window.supabase.createClient(projectUrl.origin, anonKey);
      commentsClientKey = clientKey;
    }
    return commentsClient;
  }

  function errorMessage(error) {
    return error && typeof error.message === "string"
      ? error.message
      : "Something went wrong. Please try again.";
  }

  function addCommentField(form, labelText, name, type, required, maxLength) {
    const label = makeElement("label", "comment-field");
    label.append(makeElement("span", "", labelText));
    const field = type === "textarea" ? document.createElement("textarea") : document.createElement("input");
    if (type !== "textarea") field.type = type;
    field.name = name;
    field.required = required;
    field.maxLength = maxLength;
    label.append(field);
    form.append(label);
    return field;
  }

  function setCommentStatus(status, message, isError) {
    status.textContent = message;
    status.classList.toggle("is-error", Boolean(isError));
  }

  function renderCommentList(container, comments) {
    const list = makeElement("div", "comment-list");
    if (!comments.length) {
      list.append(makeElement("p", "comments-empty", "No comments yet. Be the first to comment."));
    }

    comments.forEach((comment) => {
      const item = makeElement("article", "comment-item");
      const meta = makeElement("div", "comment-meta");
      meta.append(makeElement("strong", "comment-author", comment.display_name || "Member"));
      const date = new Date(comment.created_at);
      if (!Number.isNaN(date.getTime())) {
        const time = makeElement("time", "comment-date", date.toLocaleString());
        time.dateTime = date.toISOString();
        meta.append(time);
      }
      item.append(meta, makeElement("p", "comment-body", comment.body || ""));
      list.append(item);
    });

    container.append(list);
  }

  function renderEmailAuthForm(container, client, reloadComments) {
    const section = makeElement("section", "comment-auth");
    section.append(makeElement("p", "comment-auth-intro", "Sign in or create an account with your email to comment."));
    const form = makeElement("form", "comment-auth-form");
    const displayName = addCommentField(form, "Display name", "display-name", "text", false, 80);
    const email = addCommentField(form, "Email address", "email", "email", true, 254);
    const password = addCommentField(form, "Password (at least 8 characters)", "password", "password", true, 128);
    password.minLength = 8;
    email.autocomplete = "email";
    password.autocomplete = "current-password";
    displayName.autocomplete = "nickname";

    const actions = makeElement("div", "comment-actions");
    const signIn = makeElement("button", "comment-action-button comment-action-primary", "Sign in");
    signIn.type = "submit";
    const signUp = makeElement("button", "comment-action-button comment-action-secondary", "Create account");
    signUp.type = "button";
    actions.append(signIn, signUp);
    const status = makeElement("p", "comment-status");
    status.setAttribute("aria-live", "polite");
    form.append(actions, status);
    section.append(form);

    async function authenticate(mode) {
      if (!form.reportValidity()) return;
      if (mode === "signup" && !displayName.value.trim()) {
        displayName.setCustomValidity("Enter a display name for your comments.");
        displayName.reportValidity();
        displayName.setCustomValidity("");
        return;
      }

      signIn.disabled = true;
      signUp.disabled = true;
      setCommentStatus(status, mode === "signup" ? "Creating your account…" : "Signing in…", false);
      try {
        const result = mode === "signup"
          ? await client.auth.signUp({
            email: email.value.trim(),
            password: password.value,
            options: {
              data: { display_name: displayName.value.trim() },
              emailRedirectTo: window.location.origin
            }
          })
          : await client.auth.signInWithPassword({
            email: email.value.trim(),
            password: password.value
          });
        if (result.error) throw result.error;
        if (mode === "signup" && !result.data.session) {
          setCommentStatus(status, "Check your email to confirm your account, then sign in.", false);
          return;
        }
        reloadComments();
      } catch (error) {
        setCommentStatus(status, errorMessage(error), true);
      } finally {
        signIn.disabled = false;
        signUp.disabled = false;
      }
    }

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      authenticate("signin");
    });
    signUp.addEventListener("click", () => authenticate("signup"));
    container.append(section);
  }

  function renderCommentForm(container, client, session, targetKey, reloadComments) {
    const section = makeElement("section", "comment-compose");
    const user = session.user || {};
    const metadata = user.user_metadata || {};
    const emailName = typeof user.email === "string" ? user.email.split("@")[0] : "";
    const initialName = typeof metadata.display_name === "string" ? metadata.display_name : emailName;
    const accountLabel = makeElement("p", "comment-account", `Signed in as ${user.email || "email account"}`);
    const form = makeElement("form", "comment-form");
    const displayName = addCommentField(form, "Display name", "display-name", "text", true, 80);
    displayName.value = initialName;
    displayName.autocomplete = "nickname";
    const body = addCommentField(form, "Your comment", "body", "textarea", true, 2000);
    body.rows = 4;

    const actions = makeElement("div", "comment-actions");
    const submit = makeElement("button", "comment-action-button comment-action-primary", "Post comment");
    submit.type = "submit";
    const signOut = makeElement("button", "comment-action-button comment-action-secondary", "Sign out");
    signOut.type = "button";
    actions.append(submit, signOut);
    const status = makeElement("p", "comment-status");
    status.setAttribute("aria-live", "polite");
    form.append(actions, status);
    section.append(accountLabel, form);

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      submit.disabled = true;
      setCommentStatus(status, "Posting your comment…", false);
      try {
        const { error } = await client.from("portfolio_comments").insert({
          target_key: targetKey,
          user_id: user.id,
          display_name: displayName.value.trim(),
          body: body.value.trim()
        });
        if (error) throw error;
        reloadComments();
      } catch (error) {
        setCommentStatus(status, errorMessage(error), true);
        submit.disabled = false;
      }
    });

    signOut.addEventListener("click", async () => {
      signOut.disabled = true;
      try {
        const { error } = await client.auth.signOut();
        if (error) throw error;
        reloadComments();
      } catch (error) {
        setCommentStatus(status, errorMessage(error), true);
        signOut.disabled = false;
      }
    });
    container.append(section);
  }

  async function renderCommentPanel(panel, settings, targetKey, retry) {
    panel.replaceChildren(makeElement("p", "comments-loading", "Loading comments…"));
    try {
      const client = getCommentsClient(settings);
      const [commentsResult, sessionResult] = await Promise.all([
        client
          .from("portfolio_comments")
          .select("id, display_name, body, created_at")
          .eq("target_key", targetKey)
          .order("created_at", { ascending: false })
          .limit(100),
        client.auth.getSession()
      ]);
      if (commentsResult.error) throw commentsResult.error;
      if (sessionResult.error) throw sessionResult.error;

      const content = makeElement("div", "comments-content");
      renderCommentList(content, commentsResult.data || []);
      if (sessionResult.data.session) {
        renderCommentForm(content, client, sessionResult.data.session, targetKey, retry);
      } else {
        renderEmailAuthForm(content, client, retry);
      }
      panel.replaceChildren(content);
      return true;
    } catch (error) {
      const message = makeElement("p", "comments-error", errorMessage(error));
      const retryButton = makeElement("button", "comment-action-button comment-action-secondary", "Try again");
      retryButton.type = "button";
      retryButton.addEventListener("click", retry);
      panel.replaceChildren(message, retryButton);
      return false;
    }
  }

  function addComments(container, settings, targetKey) {
    const comments = makeElement("div", "comments");
    const toggle = makeElement("button", "comments-toggle", "Show comments");
    toggle.type = "button";
    toggle.setAttribute("aria-expanded", "false");
    const panel = makeElement("div", "comments-panel");
    panel.hidden = true;
    comments.append(toggle, panel);

    let loaded = false;
    let loading = false;
    let loadComments;
    loadComments = () => {
      if (loading) return;
      loading = true;
      renderCommentPanel(panel, settings, targetKey, loadComments)
        .then((success) => {
          loaded = success;
        })
        .finally(() => {
          loading = false;
        });
    };

    toggle.addEventListener("click", () => {
      const expanded = toggle.getAttribute("aria-expanded") === "true";
      toggle.setAttribute("aria-expanded", String(!expanded));
      panel.hidden = expanded;
      toggle.textContent = expanded ? "Show comments" : "Hide comments";
      if (!expanded && !loaded) loadComments();
    });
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

  loadPortfolio().catch((error) => {
    console.error("Failed to load portfolio content:", error);
    projectsList.replaceChildren(makeElement("p", "content-error", "Projects could not be loaded. Please try again later."));
    mediaList.replaceChildren(makeElement("p", "content-error", "Media could not be loaded. Please try again later."));
  });
});
