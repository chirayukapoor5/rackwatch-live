"use strict";
const el = (id) => document.getElementById(id);
const methods = [["g","Load-based switch"], ["b","Always boosting"], ["s","Tuned slope"]];
const nextMinute = (stamp, offset) => {
  const [hour, minute] = stamp.split(":").map(Number);
  const total = (hour * 60 + minute + offset) % 1440;
  return [Math.floor(total / 60), total % 60].map((n) => String(n).padStart(2,"0")).join(":");
};
const format = (value, digits) => value == null ? "—" : value.toFixed(digits);
const make = (tag, text) => {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
};
const tableRow = (values) => {
  const row = document.createElement("tr");
  values.forEach((value) => row.append(make("td", value)));
  return row;
};
let tape, tickIndex, timer, playing, received, settled, active, tickets, latest, histories, counts, loadId = 0;
const loaded = {};

function addTick(tick) {
  if (tick.rack.length) {
    latest = {at:tick.at, records:tick.rack};
    received += tick.rack.length;
    for (const r of tick.rack) {
      histories[r.rack].push({at:tick.at, temp:r.temp});
      if (r.g === true) {
        if (!active.has(r.rack)) {
          const ticket = {rack:r.rack, at:tick.at, status:"Open", minutes:0};
          active.set(r.rack,ticket);
          tickets.push(ticket);
        }
        active.get(r.rack).minutes++;
      } else if (r.g === false && active.has(r.rack)) {
        active.get(r.rack).status = "Cleared";
        active.delete(r.rack);
      }
    }
  }
  settled += tick.outcomes.length;
  for (const row of tick.outcomes) {
    for (const [key] of methods) {
      if (row[key]) counts[key][row.actual ? 0 : 1]++;
      else if (row.actual) counts[key][2]++;
    }
  }
}

function drawTrend() {
  const canvas = el("trend");
  const width = canvas.clientWidth;
  if (!width || !histories) return;
  const height = 154, scale = window.devicePixelRatio || 1;
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  ctx.scale(scale,scale);
  const points = histories[Number(el("rack").value)].filter((p)=>p.temp != null);
  if (!points.length) return;
  const yMin = Math.min(...points.map((p)=>p.temp)) - 0.05;
  const yMax = Math.max(...points.map((p)=>p.temp)) + 0.05;
  const x = (i) => 47 + (width - 60) * i / Math.max(1, points.length - 1);
  const y = (t) => 120 - 102 * (t-yMin)/(yMax-yMin);
  ctx.font = "11px system-ui";
  ctx.fillStyle = "#496573";
  for (let fraction=0; fraction<=1; fraction+=0.5) {
    const temperature = yMin + fraction*(yMax-yMin);
    ctx.fillText(temperature.toFixed(2),5,y(temperature)+4);
    ctx.strokeStyle = "#ddeae6";
    ctx.beginPath(); ctx.moveTo(47,y(temperature)); ctx.lineTo(width-10,y(temperature)); ctx.stroke();
  }
  ctx.fillText(points[0].at,47,141);
  if (points.length>1) {
    ctx.textAlign = "right";
    ctx.fillText(points.at(-1).at,width-10,141);
  }
  ctx.strokeStyle = "#08776a"; ctx.lineWidth = 2;
  ctx.beginPath();
  points.forEach((p,i) => i===0 ? ctx.moveTo(x(i),y(p.temp)) : ctx.lineTo(x(i),y(p.temp)));
  ctx.stroke();
  ctx.fillStyle = "#08776a";
  ctx.beginPath(); ctx.arc(x(points.length-1),y(points.at(-1).temp),3.5,0,Math.PI*2); ctx.fill();
}

function renderRacks() {
  if (!latest) return;
  el("issued").textContent = `Issued ${latest.at} · due ${nextMinute(latest.at,tape.horizon)}`;
  el("rack-rows").replaceChildren(...latest.records.map((r)=>{
    const row = tableRow([r.rack,format(r.temp,3),r.high==null ? "Unknown" : r.high ? "High" : "Below cutoff",
      r.g==null ? "Unavailable" : r.high!==false ? "Tuned slope" : "Boosting",
      r.g==null ? "No forecast" : r.g ? "Rise alert" : "No alert",format(r.p,2)]);
    if (r.g) row.children[4].classList.add("alert");
    return row;
  }));
  const selected = latest.records.find((r)=>r.rack===Number(el("rack").value));
  if (selected) el("rack-reason").textContent = selected.g==null ? "The required rack readings were incomplete." :
    `Rack ${selected.rack} projected change from tuned slope: ${format(selected.slope,3)} synthetic units. `+
    (selected.high==null ? "Tuned slope made the decision because load history was unavailable." :
      selected.high ? "Tuned slope made the decision because the activity flag fired." :
        "Boosting made the decision under the observed load condition.");
  drawTrend();
}

function renderTickets() {
  const panel = el("ticket-list");
  if (!tickets.length) {
    panel.replaceChildren(make("p","No alert tickets yet."));
    return;
  }
  const focused = document.activeElement?.dataset.ticketRack;
  const ordered = [...tickets].reverse().sort((a,b)=>Number(b.status!=="Cleared")-Number(a.status!=="Cleared"));
  panel.replaceChildren(...ordered.map((t)=>{
    const row = document.createElement("div"); row.className="ticket";
    row.append(make("span",`Rack ${t.rack} · opened ${t.at} · ${t.status} · ${t.minutes} alert minute(s)`));
    if (t.status==="Open") {
      const button = make("button","Acknowledge");
      button.type="button";
      button.dataset.ticketRack=String(t.rack);
      button.addEventListener("click",()=>{t.status="Acknowledged";render();});
      row.append(button);
    }
    return row;
  }));
  if (focused!=null) panel.querySelector(`[data-ticket-rack="${Number(focused)}"]`)?.focus();
}

function renderResults() {
  el("outcome-table").hidden = !settled;
  el("settled-note").textContent = settled ? `${settled} rack forecasts settled. The three methods use the same outcomes.` :
    "The first outcomes become available after 30 simulated minutes.";
  if (!settled) return;
  el("outcome-rows").replaceChildren(...methods.map(([key,name])=>tableRow([name,...counts[key]])));
  const max = Math.max(1,...Object.values(counts).flat());
  el("outcome-bars").replaceChildren(...methods.map(([key,name])=>{
    const line = document.createElement("div"); line.className = "bars";
    const bars = document.createElement("div");
    counts[key].forEach((n,i)=>{
      const bar = document.createElement("span");
      bar.className = ["caught","false","missed"][i];
      bar.style.width = `${100*n/max}%`;
      bars.append(bar);
    });
    line.append(make("strong",name),bars);
    return line;
  }));
}

function render() {
  const tick = tape.ticks[tickIndex];
  const finished = tickIndex>=tape.ticks.length-1;
  el("clock").textContent = tick?.at ?? "—";
  el("received").textContent = received;
  el("pending").textContent = received-settled;
  el("open").textContent = [...active.values()].filter((x)=>x.status==="Open").length;
  el("run").disabled = finished;
  el("run").textContent = playing ? "Pause" : "Resume";
  el("status").textContent = finished ? "Replay complete" : !playing ? "Paused" :
    tick?.rack.length===0 ? "Settling the last outcomes" : "Synthetic stream running";
  renderRacks(); renderTickets(); renderResults();
}

function advance() {
  if (!playing) return;
  for (let i=0; i<Number(el("speed").value) && tickIndex<tape.ticks.length-1; i++) {
    addTick(tape.ticks[++tickIndex]);
  }
  if (tickIndex>=tape.ticks.length-1) {
    clearInterval(timer);
    playing=false;
  }
  render();
}

async function restart() {
  const id = ++loadId;
  clearInterval(timer);
  playing=false;
  el("run").disabled=true;
  el("reset").disabled=true;
  const scenario = el("outage").checked ? "outage" : "standard";
  try {
    if (!loaded[scenario]) {
      const response = await fetch(scenario+".json");
      if (!response.ok) throw new Error("Synthetic events could not be loaded.");
      loaded[scenario] = await response.json();
    }
    if (id!==loadId) return;
    tape=loaded[scenario]; tickIndex=-1; received=0; settled=0; latest=null;
    active=new Map(); tickets=[]; histories=Array.from({length:8},()=>[]);
    counts=Object.fromEntries(methods.map(([key])=>[key,[0,0,0]]));
    el("run").disabled=false;
    el("reset").disabled=false;
    playing=true; advance();
    timer=setInterval(advance,1000);
  } catch (error) {
    if (id===loadId) {
      el("status").textContent=error.message;
      el("reset").disabled=false;
    }
  }
}

const tabs = [...document.querySelectorAll("[data-view]")];
function selectTab(index) {
  tabs.forEach((tab,i)=>{
    tab.setAttribute("aria-selected",i===index ? "true" : "false");
    tab.tabIndex=i===index ? 0 : -1;
    el(tab.dataset.view).hidden=i!==index;
  });
  drawTrend();
}
tabs.forEach((tab,i)=>{
  tab.addEventListener("click",()=>selectTab(i));
  tab.addEventListener("keydown",(event)=>{
    if (!["ArrowRight","ArrowLeft","Home","End"].includes(event.key)) return;
    event.preventDefault();
    const next = event.key==="Home" ? 0 : event.key==="End" ? tabs.length-1 :
      (i+tabs.length+(event.key==="ArrowRight" ? 1 : -1))%tabs.length;
    selectTab(next); tabs[next].focus();
  });
});
el("rack").append(...Array.from({length:8},(_,i)=>make("option",i)));
el("run").addEventListener("click",()=>{playing=!playing; render();});
el("reset").addEventListener("click",restart);
el("outage").addEventListener("change",restart);
el("rack").addEventListener("change",renderRacks);
window.addEventListener("resize",drawTrend);
restart();
