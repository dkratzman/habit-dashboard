(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.DailyDevotional = api;
})(typeof window !== "undefined" ? window : globalThis, function () {
  "use strict";
  const readings = [
    { id: "peace", title: "Peace in the middle of worry", reference: "Philippians 4:6–7", text: "In nothing be anxious, but in everything, by prayer and petition with thanksgiving, let your requests be made known to God. And the peace of God, which surpasses all understanding, will guard your hearts and your thoughts in Christ Jesus.", terms: /\b(anxious|anxiety|worr(?:y|ied|ies)|stress(?:ed|ful)?|pressure|overthink(?:ing)?)\b/i, connection: "You’ve mentioned {signal}. This passage invites you to bring what is weighing on you into prayer, one concern at a time, and to make room for peace alongside it.", question: "What is one concern you can name honestly in prayer today?", source: "https://ebible.org/engwebu/PHP04.htm" },
    { id: "rest", title: "Rest for a tired soul", reference: "Matthew 11:28–30", text: "“Come to me, all you who labor and are heavily burdened, and I will give you rest. Take my yoke upon you and learn from me, for I am gentle and humble in heart; and you will find rest for your souls. For my yoke is easy, and my burden is light.”", terms: /\b(tired|exhausted|overwhelmed|burn(?:ed)?\s*out|sleep|rest|fatigue|drained|too much)\b/i, connection: "Your recent notes point to {signal}. Jesus’ invitation here is to bring the burden to him and receive rest, rather than carrying everything alone.", question: "What could it look like to accept a little rest or help today?", source: "https://ebible.org/engwebu/MAT11.htm" },
    { id: "perseverance", title: "Keep going in what is good", reference: "Galatians 6:9", text: "Let’s not be weary in doing good, for we will reap in due season if we don’t give up.", terms: /\b(miss(?:ed|ing)?|fail(?:ed|ure)?|behind|progress|goal|habit|discipline|workout|practice|stuck|keep going|trying)\b/i, connection: "You’ve been reflecting on {signal}. This verse recognizes that steady effort can feel tiring, and encourages patience with the good work already underway.", question: "What is one small good thing worth continuing, even if progress feels slow?", source: "https://ebible.org/engwebu/GAL06.htm" },
    { id: "wisdom", title: "Ask for wisdom", reference: "James 1:5", text: "But if any of you lacks wisdom, let him ask of God, who gives to all liberally and without reproach, and it will be given to him.", terms: /\b(decid(?:e|ing|ed)|decision|choice|choices|uncertain|uncertainty|unsure|confus(?:ed|ing)|direction|what should i)\b/i, connection: "You’ve been considering {signal}. James offers a simple next step for uncertain moments: ask God for wisdom without shame about needing guidance.", question: "Where would you most like wisdom or clarity today?", source: "https://ebible.org/engwebu/JAS01.htm" },
    { id: "kindness", title: "Choose compassion", reference: "Colossians 3:12–13", text: "Put on therefore, as God’s chosen ones, holy and beloved, a heart of compassion, kindness, lowliness, humility, and perseverance; bearing with one another, and forgiving each other, if any man has a complaint against any; even as Christ forgave you, so you also do.", terms: /\b(family|relationship|friend|marriage|patient|kindness|compassion|forgiv|conflict|connect(?:ion|ing)?)\b/i, connection: "Your notes touch on {signal}. This reading points toward compassion and patience in relationships, including the way you speak to yourself.", question: "Who could receive a small act of patience or kindness from you today?", source: "https://ebible.org/engwebu/COL03.htm" },
    { id: "hope", title: "A prayer for hope", reference: "Romans 15:13", text: "Now may the God of hope fill you with all joy and peace in believing, that you may abound in hope in the power of the Holy Spirit.", terms: /\b(discouraged|lonely|sad|hard|difficult|struggl(?:e|ing)|hope|low point|rough day)\b/i, connection: "You’ve noted {signal}. This short blessing holds hope and peace together, offering encouragement without asking you to pretend things are easy.", question: "What would hope look like in one small, practical step today?", source: "https://ebible.org/engwebu/ROM15.htm" },
    { id: "gratitude", title: "Notice what is good", reference: "Philippians 4:8", text: "Finally, brothers, whatever things are true, whatever things are honorable, whatever things are just, whatever things are pure, whatever things are lovely, whatever things are of good report: if there is any virtue and if there is anything worthy of praise, think about these things.", terms: /\b(grateful|gratitude|thankful|blessed|happy|joy|good day|appreciat(?:e|ed|ion))\b/i, connection: "Your recent entries include {signal}. This verse encourages you to give good things your attention and let gratitude become part of the day’s rhythm.", question: "What is one good thing from today that you want to remember?", source: "https://ebible.org/engwebu/PHP04.htm" }
  ];
  const dateKey = value => {
    if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
    if (!value) return "";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
  };
  function hashString(value) {
    let hash = 2166136261;
    for (let i = 0; i < value.length; i += 1) { hash ^= value.charCodeAt(i); hash = Math.imul(hash, 16777619); }
    return (hash >>> 0).toString(36);
  }
  function buildDevotional(entries, options) {
    const config = options || {};
    const now = config.now instanceof Date ? config.now : new Date();
    const today = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
    const dated = (Array.isArray(entries) ? entries : []).map(entry => ({ ...entry, _date: dateKey(entry.date || entry.rawTimestamp) })).filter(entry => entry._date && entry._date <= today).sort((a, b) => a._date.localeCompare(b._date));
    const latest = dated[dated.length - 1] || null;
    const startDate = daysAgo => new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo);
    const asKey = d => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
    const weekKey = asKey(startDate(6)), monthKey = asKey(startDate(29));
    const recent = dated.filter(entry => entry._date >= monthKey);
    const lastWeek = recent.filter(entry => entry._date >= weekKey);
    const latestAge = latest ? Math.max(0, Math.floor((now - new Date(latest._date + "T12:00:00")) / 86400000)) : null;
    const scores = readings.map(reading => ({ reading, score: 0, signalText: "" }));
    recent.forEach(entry => {
      const age = Math.max(0, Math.floor((now - new Date(entry._date + "T12:00:00")) / 86400000));
      const weight = age === 0 ? 5 : age <= 6 ? 2.5 : 1;
      const note = (entry.dailyKeyword || "") + " " + (entry.dailySummary || "");
      if (!note.trim()) return;
      scores.forEach(item => {
        const match = note.match(item.reading.terms);
        if (match) { item.score += weight; if (age === 0 || !item.signalText) item.signalText = match[0].toLowerCase(); }
      });
    });
    const recentLow = lastWeek.filter(entry => [entry.overallFeeling, entry.mentalFeeling, entry.energyFeeling].some(value => Number.isFinite(value) && value <= 2)).length;
    const recentHigh = lastWeek.filter(entry => [entry.overallFeeling, entry.mentalFeeling, entry.energyFeeling].some(value => Number.isFinite(value) && value >= 4)).length;
    scores.find(x => x.reading.id === "rest").score += recentLow * 0.8;
    scores.find(x => x.reading.id === "hope").score += recentLow * 0.65;
    scores.find(x => x.reading.id === "gratitude").score += recentHigh * 0.35;
    if (latest) {
      const habitSignals = [["goalYes", "working toward a goal"], ["workoutYes", "movement"], ["journalYes", "making time to reflect"], ["readYes", "reading"], ["mediaYes", "being intentional with media"], ["pianoYes", "music practice"]];
      const didGoodThing = habitSignals.find(([key]) => latest[key] === true);
      const persistence = scores.find(x => x.reading.id === "perseverance");
      if (didGoodThing) { persistence.score += 0.65; persistence.signalText ||= didGoodThing[1]; }
      if (latest.goalYes === false) { persistence.score += 0.5; persistence.signalText ||= "a goal that is taking time"; }
    }
    const latestNote = latest ? ((latest.dailyKeyword || "") + " " + (latest.dailySummary || "")).trim() : "";
    scores.sort((a, b) => b.score - a.score);
    const top = scores[0].score;
    const topGroup = scores.filter(item => item.score >= top - 0.8);
    const fingerprintSource = recent.map(entry => [entry._date, entry.dailyKeyword, entry.dailySummary, entry.overallFeeling, entry.mentalFeeling, entry.energyFeeling, entry.goalYes, entry.workoutYes, entry.journalYes, entry.readYes, entry.mediaYes, entry.pianoYes].join("|")).join("\n");
    const fingerprint = hashString(fingerprintSource);
    const pick = parseInt(hashString(today + "|" + (config.userId || "local") + "|" + fingerprint).slice(-5), 36) % topGroup.length;
    const selected = topGroup[pick].reading;
    const selectedScore = scores.find(item => item.reading.id === selected.id);
    const connection = selected.connection.replace("{signal}", selectedScore.signalText || "the habits you’re building");
    let basis = "A reading for today";
    if (latest && latestAge === 0 && latestNote) basis = "Connected to your latest entry";
    else if (lastWeek.length) basis = "Connected to your recent entries";
    else if (latest) basis = "Based on your latest entry";
    return {
      day: today,
      dateLabel: new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(now),
      title: selected.title, reference: selected.reference, text: selected.text, connection, question: selected.question,
      basis, source: selected.source, translation: "World English Bible Updated (WEBU)", fingerprint
    };
  }
  function render(containerId, devotional) {
    const container = document.getElementById(containerId);
    const dateNode = document.getElementById("daily-devotional-date");
    if (!container || !devotional) return;
    if (dateNode) dateNode.textContent = devotional.dateLabel;
    container.replaceChildren();
    const add = (tag, className, text) => {
      const node = document.createElement(tag);
      if (className) node.className = className;
      node.textContent = text;
      container.appendChild(node);
      return node;
    };
    add("p", "daily-devotional__basis", devotional.basis);
    add("h3", "daily-devotional__reading-title", devotional.title);
    const scripture = document.createElement("blockquote");
    scripture.className = "daily-devotional__scripture";
    scripture.textContent = "“" + devotional.text + "”";
    container.appendChild(scripture);
    const citation = document.createElement("p");
    citation.className = "daily-devotional__citation";
    const link = document.createElement("a");
    link.href = devotional.source;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = devotional.reference + " · " + devotional.translation + " ↗";
    citation.appendChild(link);
    container.appendChild(citation);
    add("h4", "daily-devotional__section-label", "A connection");
    add("p", "daily-devotional__connection", devotional.connection);
    add("h4", "daily-devotional__section-label", "Reflect");
    add("p", "daily-devotional__question", devotional.question);
    add("p", "daily-devotional__privacy", "Selected on this device from your recent entries. Your notes are not sent to an AI service.");
  }
  return { buildDevotional, render };
});
