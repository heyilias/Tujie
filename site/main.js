// TuJie landing page: language switch (EN / 中), the hero's looping demo, the gallery tabs,
// reveal on scroll and the sign-up form. No framework, no tracking.

/* ------------------------------------------------------------------
 * Settings: fill these in before you upload the site.
 *  DOWNLOAD_URL      the installer, e.g. "https://tujie.app/download/TuJie-Setup.exe" or a
 *                    GitHub Releases link. Empty: the button asks people to join the list.
 *  SIGNUP_ENDPOINT   where the email form posts (Formspree, Tally, a Hostinger PHP script…),
 *                    sent as JSON {email, language}. Empty: falls back to CONTACT_EMAIL.
 *  CONTACT_EMAIL     a mailbox for sign-ups when there is no endpoint (opens the mail app).
 * ------------------------------------------------------------------ */
const CONFIG = {
  DOWNLOAD_URL: "",
  SIGNUP_ENDPOINT: "",
  CONTACT_EMAIL: "",
};

const ZH = {
  "nav.what": "能讲什么",
  "nav.how": "怎么用",
  "nav.trust": "为什么可信",
  "nav.faq": "常见问题",
  "nav.cta": "获取图解",
  "hero.eyebrow": "Windows 免费测试版 · 为读论文而生",
  "hero.h1a": "框一下，",
  "hero.h1b": "就在原处",
  "hero.h1c": "给你讲明白。",
  "hero.lead": "看不懂的段落、表格、图、公式或代码，拖个框选中。图解会在页面上边画、边动、边讲给你听，中文或英文都行。",
  "hero.download": "下载 Windows 版",
  "hero.see": "看看它能做什么",
  "hero.keys": "在屏幕上任何地方",
  "demo.section": "为什么用自注意力",
  "demo.layer": "层类型",
  "demo.cost": "每层计算量",
  "demo.steps": "顺序步数",
  "demo.note": "越少 = 越能并行",
  "demo.title": "注意力：用计算换距离",
  "demo.opening": "这张表比较了三种层。我们来看哪一种最快，又要付出什么代价。",
  "demo.raceTitle": "必须排队等的步数",
  "demo.raceNote": "一句 1,000 个词的话",
  "works.title": "叠在任何应用上使用，无需插件，无需复制粘贴",
  "works.wechat": "微信公众号文章",
  "works.slides": "课程幻灯片",
  "why.h2": "读论文，不该是十个标签页加一个聊天机器人",
  "why.oldTag": "现在",
  "why.oldH": "截图、粘贴、读一大段文字",
  "why.oldP": "你把表格截图贴进聊天框，换来几段文字，在另一个窗口里，讲的是一个你已经看不见的东西。",
  "why.newTag": "用图解",
  "why.newH": "讲解来到页面上",
  "why.newP": "你选中的部分会亮起来。旁边的图一步步画出来，配着平静的语音，每个箭头都指回它讲的那句话、那个格子或那条曲线。",
  "what.h2": "它知道你选的是什么，并画出最合适的图",
  "what.sub": "以下都是从应用里截下来的真实讲解。",
  "what.tTable": "表格",
  "what.tFigure": "图表与插图",
  "what.tFlow": "段落",
  "what.tHeat": "热力图",
  "what.tCode": "代码",
  "what.tSentence": "一句话",
  "what.cTableH": "每一列都打分，每个公式都变成真实数字。",
  "what.cTableP": "图解从截图里读出整张表，在页面上标出每列最好和最差的格子，再把公式算成真实数字比一比：1 步对 1,000 步。",
  "what.cFigH": "直接在图上带你看一遍。",
  "what.cFigP": "坐标轴、数据系列和关键规律，一个一个在真实的图上圈出来，就像助教带你读图。",
  "what.cFlowH": "一个过程，变成一组会动的方块。",
  "what.cFlowP": "讲到哪一步，哪一步就亮起来，信息沿着连线流动，页面上的原句也用同样的颜色划出来。",
  "what.cHeatH": "热力图、散点图、结构图。",
  "what.cHeatP": "行、列和说明问题的格子，就在原处讲清楚，也告诉你颜色代表什么。",
  "what.cCodeH": "代码，一步一步走。",
  "what.cCodeP": "逐行讲解并带上示例数值，让你看到状态怎么变，而不是靠猜。",
  "what.cSentH": "哪怕只是一句话，也给你一张图。",
  "what.cSentP": "一句很密的论断或一个标题，会变成一张小图：核心想法和它的组成部分，边讲边搭起来。",
  "what.k1": "段落与方法",
  "what.k2": "结果表格",
  "what.k3": "折线、柱状、散点图",
  "what.k4": "热力图",
  "what.k5": "模型结构图",
  "what.k6": "流程图",
  "what.k7": "公式",
  "what.k8": "代码",
  "what.k9": "时间线与历史",
  "what.k10": "对比",
  "what.k11": "帖子与讨论串",
  "how.h2": "三秒开始，不用开新窗口。",
  "how.s1h": "按下",
  "how.s1p": "在任何应用里：PDF 阅读器、浏览器、幻灯片。屏幕会定格，方便你框选。",
  "how.s2h": "拖一个框",
  "how.s2p": "框住你看不懂的部分。图解只会截取这个框。",
  "how.s3h": "看着听",
  "how.s3p": "几秒内先用大白话开个头，然后图跟着语音一步步画出来。",
  "how.pill": "暂停、重播、字幕、追问，或在讲解中途切换中文和英文，都在这一个小工具条里。",
  "trust.h2": "一个你可以核对的讲解",
  "trust.g1h": "以你的页面为依据",
  "trust.g1p": "每个框、标签和箭头都对应你选中内容里的一句原文、一个格子或一行代码。没有出处的内容会被检查步骤剔除，所以它不会凭空编造。",
  "trust.g2h": "数字算得准",
  "trust.g2p": "表格里是公式时，应用会用一个真实的例子自己算出结果，从不让模型去猜算术。",
  "trust.g3h": "从设计上保护隐私",
  "trust.g3p": "只有你按下快捷键时才会看，只看你框住的部分，读完就把图片丢掉。",
  "trust.g4h": "中文和英文",
  "trust.g4p": "讲解跟着你的语言，也能实时切换。专业术语保留英文，帮你熟悉本领域的词汇，读的时候还会自动积累一份术语表。",
  "who.h2": "为读难懂内容的人而做",
  "who.a1h": "研究生",
  "who.a1p": "啃方法部分、消融表格和损失函数，不再读着读着就迷路。",
  "who.a2h": "研究人员",
  "who.a2p": "快速浏览领域外的论文，看懂真正关键的那张图。",
  "who.a3h": "自学者",
  "who.a3p": "博客、文档和讨论串，像一位耐心的老师那样，用你的语言讲给你听。",
  "dl.h2": "获取 Windows 版图解",
  "dl.p": "测试期间免费。支持 Windows 10 和 11。装好之后，在任何应用里按 Ctrl+Shift+E 即可。",
  "dl.btn": "下载测试版",
  "dl.soon": "下载即将开放。留下你的邮箱，我们会第一时间发给你。",
  "dl.formLabel": "用 Mac，或者想收到更新？加入名单。",
  "dl.placeholder": "you@university.edu",
  "dl.join": "加入",
  "faq.h2": "常见问题",
  "faq.q1": "免费吗？",
  "faq.a1": "测试期间免费。之后会推出面向重度使用的专业版，测试版依然够日常阅读使用。",
  "faq.q2": "能在哪些应用里用？",
  "faq.a2": "屏幕上的任何应用：PDF 阅读器、浏览器、幻灯片、Notion、微信。图解读取你框住的区域，不需要在应用里装任何东西。",
  "faq.q3": "可以选哪些内容？",
  "faq.a3": "一段话、一句话、一个标题、表格、图表或插图、结构图、公式或代码。图解会自己判断用哪种图讲最清楚。",
  "faq.q4": "它会看我的整个屏幕吗？",
  "faq.a4": "不会。只在你按下快捷键时截取，只截你框住的部分，读完就丢弃图片。",
  "faq.q5": "它会讲错吗？",
  "faq.a5": "图里的每个部分都必须指向你选中内容里的某处，指不到的会被剔除。把鼠标移到任何部分上，就能看到它在页面上的出处。",
  "faq.q6": "有 Mac 版吗？",
  "faq.a6": "先做 Windows 版。在上面加入名单，Mac 版准备好时我们会通知你。",
  "foot.tag": "讲解，就画在你读的地方。",
};

const MSG = {
  en: {
    ok: "Thanks! You're on the list.",
    bad: "Please enter a valid email address.",
    fail: "That didn't go through. Please try again in a moment.",
    mail: "Your mail app will open to send the request.",
    none: "Sign-up isn't connected yet. Please check back soon.",
  },
  zh: {
    ok: "谢谢！你已加入名单。",
    bad: "请输入有效的邮箱地址。",
    fail: "没有提交成功，请稍后再试。",
    mail: "将打开你的邮件应用来发送申请。",
    none: "报名还未开通，请稍后再来。",
  },
};

// ---------- language ----------
const english = new Map();
document.querySelectorAll("[data-i18n]").forEach((el) => english.set(el, el.textContent));
const placeholders = new Map();
document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => placeholders.set(el, el.getAttribute("placeholder")));
let lang = "en";

function setLanguage(next) {
  lang = next === "zh" ? "zh" : "en";
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  english.forEach((text, el) => {
    const key = el.getAttribute("data-i18n");
    el.textContent = lang === "zh" && ZH[key] ? ZH[key] : text;
  });
  placeholders.forEach((text, el) => {
    const key = el.getAttribute("data-i18n-placeholder");
    el.setAttribute("placeholder", lang === "zh" && ZH[key] ? ZH[key] : text);
  });
  document.querySelectorAll(".lang button").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.lang === lang)));
  try { localStorage.setItem("tujie.site.lang", lang); } catch {}
  replay();
}

document.querySelectorAll(".lang button").forEach((b) => b.addEventListener("click", () => setLanguage(b.dataset.lang)));

// ---------- the hero's demo, on a loop ----------
const stage = document.querySelector(".stage");
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
function replay() {
  if (!stage || reduced) return;
  // Fit the selection box to the table as it is laid out (its height changes with the language).
  const table = stage.querySelector(".mini");
  if (table) {
    stage.style.setProperty("--sel-top", `${table.offsetTop - 8}px`);
    stage.style.setProperty("--sel-h", `${table.offsetHeight + 16}px`);
  }
  stage.classList.remove("play");
  void stage.offsetWidth; // restart the CSS animations
  stage.classList.add("play");
}
if (stage && !reduced) {
  setInterval(() => { if (!document.hidden) replay(); }, 12000);
}

// The first language: the one chosen before, else the browser's (中文 for a Chinese browser).
let saved = null;
try { saved = localStorage.getItem("tujie.site.lang"); } catch {}
setLanguage(saved || ((navigator.language || "").toLowerCase().startsWith("zh") ? "zh" : "en"));

// ---------- gallery tabs ----------
const tabs = [...document.querySelectorAll(".tabs [role=tab]")];
function pick(tab) {
  tabs.forEach((t) => t.setAttribute("aria-selected", String(t === tab)));
  document.querySelectorAll(".shot").forEach((s) => s.classList.toggle("is-on", s.dataset.shot === tab.dataset.shot));
}
tabs.forEach((t, i) => {
  t.addEventListener("click", () => pick(t));
  t.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const next = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
    next.focus();
    pick(next);
  });
});

// ---------- reveal on scroll ----------
const revealed = document.querySelectorAll("section:not(.hero) > *");
if ("IntersectionObserver" in window && !reduced) {
  const io = new IntersectionObserver((entries) => entries.forEach((e) => {
    if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
  }), { threshold: 0.12 });
  revealed.forEach((el) => { el.classList.add("reveal"); io.observe(el); });
}

// ---------- download ----------
const download = document.getElementById("download-link");
if (CONFIG.DOWNLOAD_URL) {
  download.href = CONFIG.DOWNLOAD_URL;
  download.setAttribute("download", "");
} else {
  download.addEventListener("click", (e) => {
    e.preventDefault();
    document.getElementById("download-soon").hidden = false;
    document.getElementById("email").focus();
  });
}

// ---------- sign-up ----------
const form = document.getElementById("signup");
const msg = document.getElementById("form-msg");
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = form.email.value.trim();
  const say = (key, kind) => { msg.textContent = MSG[lang][key]; msg.className = `form-msg ${kind || ""}`; };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return say("bad", "err");
  if (CONFIG.SIGNUP_ENDPOINT) {
    try {
      const res = await fetch(CONFIG.SIGNUP_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ email, language: lang }),
      });
      if (!res.ok) throw new Error(String(res.status));
      form.reset();
      return say("ok", "ok");
    } catch {
      return say("fail", "err");
    }
  }
  if (CONFIG.CONTACT_EMAIL) {
    window.location.href = `mailto:${CONFIG.CONTACT_EMAIL}?subject=${encodeURIComponent("TuJie beta")}&body=${encodeURIComponent(email)}`;
    return say("mail");
  }
  say("none");
});

document.getElementById("year").textContent = String(new Date().getFullYear());
