/* Dashboard interativo TCTA — Pacotes A, B e C (inspirado em ProjetoMestradoMatheusOtimizado) */
(function () {
  "use strict";

  const MANIFEST = window.TCTA_MANIFEST;
  const SUMMARY = window.TCTA_SUMMARY;
  const STOCKS = window.TCTA_STOCKS;

  const STRAT_COLORS = {
    Fcnn: "#0d9488",
    Lstm: "#2563eb",
    BuyHold: "#64748b",
    MACD: "#d97706",
    Bollinger: "#dc2626",
  };

  const STRAT_LABELS = {
    Fcnn: "TCTA-DNN (FCNN)",
    Lstm: "TCTA-LSTM",
    BuyHold: "Buy & Hold",
    MACD: "MACD (EMA5/10)",
    Bollinger: "Bollinger (5, 1.5σ)",
  };

  const STRAT_ORDER = ["Fcnn", "Lstm", "BuyHold", "MACD", "Bollinger"];
  const CLASS_ORDER = ["U", "C", "D"];
  const CLASS_LABELS = { U: "Alta (U)", C: "Constante (C)", D: "Baixa (D)" };
  const CLASS_COLORS = { U: "#0d9488", C: "#94a3b8", D: "#dc2626" };
  const FEE_GRID = [0.0, 0.0003, 0.001, 0.0025, 0.005];
  const BASE_FEE = 0.0003;

  const AVAIL_TICKERS = SUMMARY.tabela_artigo
    .filter((r) => r.disponivel_csv && STOCKS[r.ticker]?.reexecucao)
    .map((r) => r.ticker);

  let state = {
    activeTab: "overview",
    unit: "pct",
    sortCol: "Fcnn",
    sortDir: "desc",
    search: "",
    sector: "ALL",
    selectedTicker: "BOVA11.SA",
    signalStrategy: "Fcnn",
    showBollinger: true,
    opsStrategy: "Fcnn",
    auditStrategy: "BuyHold",
    accScope: "ALL",
    confThreshold: 0,
    simCapital: 10000,
    simFee: 0.0003,
    simTickers: [...AVAIL_TICKERS],
    citeFormat: "abnt",
    dark: false,
  };

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------
  function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  function baseLayout(overrides = {}) {
    const grid = cssVar("--border") || "#e2e8f0";
    const text = cssVar("--text") || "#0f172a";
    const muted = cssVar("--text-muted") || "#64748b";
    return Object.assign(
      {
        paper_bgcolor: "transparent",
        plot_bgcolor: "transparent",
        font: { family: "Inter, -apple-system, sans-serif", color: text, size: 12 },
        margin: { t: 24, r: 18, b: 48, l: 56 },
        xaxis: { gridcolor: grid, linecolor: grid, zerolinecolor: grid, tickfont: { color: muted } },
        yaxis: { gridcolor: grid, linecolor: grid, zerolinecolor: grid, tickfont: { color: muted } },
        legend: { orientation: "h", y: 1.12, x: 0, font: { size: 11.5 } },
      },
      overrides
    );
  }

  const PLOT_CFG = { responsive: true, displaylogo: false, modeBarButtonsToRemove: ["lasso2d", "select2d"] };

  function fmtPct(v) {
    if (v === null || v === undefined || Number.isNaN(v)) return "—";
    const sign = v > 0 ? "+" : "";
    return `${sign}${Number(v).toFixed(2).replace(".", ",")}%`;
  }

  function fmtRs(v) {
    if (v === null || v === undefined || Number.isNaN(v)) return "—";
    return "R$ " + Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function fmtIntRs(v) {
    if (v === null || v === undefined || Number.isNaN(v)) return "—";
    return "R$ " + Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 0 });
  }

  function fmtPval(p) {
    if (p === null || p === undefined || Number.isNaN(p)) return "—";
    return p < 0.0001 ? "< 0,0001" : p.toFixed(4).replace(".", ",");
  }

  function calcDrawdownSeries(curve) {
    let peak = -Infinity;
    return curve.map((v) => {
      if (v > peak) peak = v;
      return peak > 0 ? +(((v / peak) - 1) * 100).toFixed(2) : 0;
    });
  }

  function exportarCSV(nomeArquivo, cabecalhos, linhas) {
    const esc = (x) => {
      const s = String(x ?? "").replace(/"/g, '""');
      return /[;"\n]/.test(s) ? `"${s}"` : s;
    };
    const csv = "\uFEFF" + [cabecalhos.map(esc).join(";"), ...linhas.map((r) => r.map(esc).join(";"))].join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = nomeArquivo;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function syncUrlState() {
    const params = new URLSearchParams();
    if (state.activeTab !== "overview") params.set("tab", state.activeTab);
    if (state.activeTab === "stock" || state.selectedTicker !== "BOVA11.SA") {
      params.set("ticker", state.selectedTicker);
    }
    const qs = params.toString();
    const newUrl = qs ? `${location.pathname}?${qs}` : location.pathname;
    history.replaceState(null, "", newUrl);
  }

  function loadUrlState() {
    const params = new URLSearchParams(location.search);
    const tab = params.get("tab");
    const ticker = params.get("ticker");
    const validTabs = ["overview", "stock", "accuracy", "compare", "simulator", "clusters", "about"];
    if (tab && validTabs.includes(tab)) state.activeTab = tab;
    if (ticker && STOCKS[ticker]) state.selectedTicker = ticker;
  }

  function switchTab(tabId) {
    state.activeTab = tabId;
    document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tabId));
    document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${tabId}`));
    syncUrlState();
    rerenderActiveTab();
  }

  // -------------------------------------------------------------------------
  // Shell, Theme, URL Link & Command Palette (Ctrl+K)
  // -------------------------------------------------------------------------
  function initShell() {
    const chip = document.getElementById("status-chip");
    chip.textContent = `${MANIFEST.ativos_csv_disponiveis}/${MANIFEST.total_ativos} ativos com CSV + .h5`;
    chip.className = MANIFEST.ativos_csv_disponiveis === MANIFEST.total_ativos ? "chip ok" : "chip warn";
    document.getElementById("footer-meta").textContent =
      `Período de trade: ${MANIFEST.artigo.periodo_trade} • Compatível com GitHub Pages e acesso offline`;

    const copyLinkBtn = document.getElementById("btn-copy-link");
    copyLinkBtn.addEventListener("click", async () => {
      syncUrlState();
      try {
        await navigator.clipboard.writeText(location.href);
      } catch {
        const ta = document.createElement("textarea");
        ta.value = location.href;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      copyLinkBtn.textContent = "Link copiado!";
      setTimeout(() => { copyLinkBtn.textContent = "Copiar link"; }, 1600);
    });

    const themeBtn = document.getElementById("theme-toggle");
    themeBtn.addEventListener("click", () => {
      state.dark = !state.dark;
      document.documentElement.setAttribute("data-theme", state.dark ? "dark" : "light");
      themeBtn.textContent = state.dark ? "Modo claro" : "Modo escuro";
      rerenderActiveTab();
    });

    document.querySelectorAll(".tab").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });
  }

  function initCommandPalette() {
    const backdrop = document.getElementById("cmd-backdrop");
    const input = document.getElementById("cmd-input");
    const list = document.getElementById("cmd-list");
    const openBtn = document.getElementById("btn-open-cmd");

    const items = [];
    document.querySelectorAll(".tab").forEach((t) => {
      items.push({
        type: "Aba",
        label: t.textContent.trim(),
        sub: "Navegar para seção",
        action: () => switchTab(t.dataset.tab),
      });
    });
    SUMMARY.tabela_artigo.forEach((r) => {
      items.push({
        type: "Ativo",
        label: r.ticker,
        sub: `${r.setor} • Vencedor: ${STRAT_LABELS[r.vencedor]}`,
        action: () => {
          state.selectedTicker = r.ticker;
          document.getElementById("select-stock").value = r.ticker;
          switchTab("stock");
        },
      });
    });
    [...new Set(SUMMARY.tabela_artigo.map((r) => r.setor))].sort().forEach((sec) => {
      items.push({
        type: "Setor",
        label: sec,
        sub: "Filtrar tabela em Visão Geral",
        action: () => {
          state.sector = sec;
          document.getElementById("filter-sector").value = sec;
          switchTab("overview");
        },
      });
    });

    let filtered = items;
    let cursor = 0;

    function renderList() {
      const q = input.value.trim().toLowerCase();
      filtered = q
        ? items.filter((it) => `${it.label} ${it.sub} ${it.type}`.toLowerCase().includes(q))
        : items;
      if (cursor >= filtered.length) cursor = 0;
      list.innerHTML = filtered.slice(0, 30)
        .map(
          (it, idx) => `<div class="cmd-item ${idx === cursor ? "active" : ""}" data-idx="${idx}">
            <span><strong>${it.label}</strong> <small>${it.sub}</small></span>
            <span class="chip">${it.type}</span>
          </div>`
        )
        .join("") || `<div class="cmd-item"><small>Nenhum resultado encontrado.</small></div>`;
      list.querySelectorAll(".cmd-item[data-idx]").forEach((el) => {
        el.addEventListener("click", () => {
          const it = filtered[Number(el.dataset.idx)];
          if (it) { close(); it.action(); }
        });
      });
    }

    function open() {
      backdrop.classList.add("open");
      input.value = "";
      cursor = 0;
      renderList();
      input.focus();
    }

    function close() {
      backdrop.classList.remove("open");
    }

    openBtn.addEventListener("click", open);
    backdrop.addEventListener("click", (e) => { if (e.target === backdrop) close(); });
    input.addEventListener("input", () => { cursor = 0; renderList(); });
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        cursor = Math.min(cursor + 1, Math.min(filtered.length, 30) - 1);
        renderList();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        cursor = Math.max(cursor - 1, 0);
        renderList();
      } else if (e.key === "Enter" && filtered[cursor]) {
        e.preventDefault();
        const it = filtered[cursor];
        close();
        it.action();
      } else if (e.key === "Escape") {
        close();
      }
    });

    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (backdrop.classList.contains("open")) close();
        else open();
      } else if (e.key === "Escape" && backdrop.classList.contains("open")) {
        close();
      }
    });
  }

  function rerenderActiveTab() {
    if (state.activeTab === "overview") renderOverview();
    else if (state.activeTab === "stock") renderStockExplorer();
    else if (state.activeTab === "accuracy") renderAccuracy();
    else if (state.activeTab === "compare") renderCompare();
    else if (state.activeTab === "simulator") renderSimulator();
    else if (state.activeTab === "clusters") renderClusters();
    else if (state.activeTab === "about") renderAbout();
  }

  // -------------------------------------------------------------------------
  // TAB 1: OVERVIEW
  // -------------------------------------------------------------------------
  function initOverviewControls() {
    const btnPct = document.getElementById("btn-unit-pct");
    const btnRs = document.getElementById("btn-unit-rs");
    btnPct.addEventListener("click", () => {
      state.unit = "pct";
      btnPct.classList.add("active");
      btnRs.classList.remove("active");
      renderOverview();
    });
    btnRs.addEventListener("click", () => {
      state.unit = "rs";
      btnRs.classList.add("active");
      btnPct.classList.remove("active");
      renderOverview();
    });

    const sectors = [...new Set(SUMMARY.tabela_artigo.map((r) => r.setor))].sort();
    const selSector = document.getElementById("filter-sector");
    sectors.forEach((s) => {
      const opt = document.createElement("option");
      opt.value = s;
      opt.textContent = s;
      selSector.appendChild(opt);
    });
    selSector.addEventListener("change", () => {
      state.sector = selSector.value;
      renderOverviewTable();
    });

    document.getElementById("search-stock").addEventListener("input", (e) => {
      state.search = e.target.value.trim().toLowerCase();
      renderOverviewTable();
    });

    document.querySelectorAll("#table-overview th[data-sort]").forEach((th) => {
      th.addEventListener("click", () => {
        const col = th.dataset.sort;
        if (state.sortCol === col) state.sortDir = state.sortDir === "desc" ? "asc" : "desc";
        else {
          state.sortCol = col;
          state.sortDir = col === "ticker" || col === "setor" || col === "vencedor" ? "asc" : "desc";
        }
        renderOverviewTable();
      });
    });

    document.getElementById("btn-export-overview").addEventListener("click", () => {
      const rows = getFilteredOverviewRows();
      const head = ["Ativo", "Setor", "BuyHold", "TCTA-DNN", "TCTA-LSTM", "MACD", "Bollinger", "Vencedor", "CSV_Disponivel"];
      const data = rows.map((r) => {
        const src = state.unit === "pct" ? r.retornos_pct : r.saldos_rs;
        return [r.ticker, r.setor, src.BuyHold, src.Fcnn, src.Lstm, src.MACD, src.Bollinger, STRAT_LABELS[r.vencedor], r.disponivel_csv ? "Sim" : "Nao"];
      });
      exportarCSV(`tcta_tabela4_${state.unit}.csv`, head, data);
    });
  }

  function getFilteredOverviewRows() {
    const rows = SUMMARY.tabela_artigo.filter((r) => {
      if (state.sector !== "ALL" && r.setor !== state.sector) return false;
      if (state.search && !`${r.ticker} ${r.setor}`.toLowerCase().includes(state.search)) return false;
      return true;
    });
    rows.sort((a, b) => {
      let va, vb;
      if (STRAT_ORDER.includes(state.sortCol)) {
        va = state.unit === "pct" ? a.retornos_pct[state.sortCol] : a.saldos_rs[state.sortCol];
        vb = state.unit === "pct" ? b.retornos_pct[state.sortCol] : b.saldos_rs[state.sortCol];
      } else {
        va = a[state.sortCol];
        vb = b[state.sortCol];
      }
      if (va < vb) return state.sortDir === "asc" ? -1 : 1;
      if (va > vb) return state.sortDir === "asc" ? 1 : -1;
      return 0;
    });
    return rows;
  }

  function renderSectorHeatmap() {
    const bySector = {};
    SUMMARY.tabela_artigo.forEach((r) => {
      if (!bySector[r.setor]) bySector[r.setor] = [];
      bySector[r.setor].push(r);
    });
    const sectors = Object.keys(bySector).sort((a, b) => {
      const ma = bySector[a].reduce((s, x) => s + x.retornos_pct.Fcnn, 0) / bySector[a].length;
      const mb = bySector[b].reduce((s, x) => s + x.retornos_pct.Fcnn, 0) / bySector[b].length;
      return mb - ma;
    });
    const z = sectors.map((sec) =>
      STRAT_ORDER.map((id) => {
        const arr = bySector[sec];
        return +(arr.reduce((s, x) => s + x.retornos_pct[id], 0) / arr.length).toFixed(2);
      })
    );
    const text = z.map((row) => row.map((v) => fmtPct(v)));
    const yLabels = sectors.map((s) => `${s} (n=${bySector[s].length})`);

    Plotly.newPlot(
      "chart-sector-heatmap",
      [
        {
          type: "heatmap",
          z,
          x: STRAT_ORDER.map((id) => STRAT_LABELS[id]),
          y: yLabels,
          text,
          texttemplate: "%{text}",
          textfont: { size: 11.5 },
          zmid: 0,
          colorscale: [[0, "#dc2626"], [0.5, state.dark ? "#1e293b" : "#f8fafc"], [1, "#0d9488"]],
          colorbar: { title: "Ret. (%)", thickness: 12 },
          hovertemplate: "<b>%{y}</b><br>%{x}: %{text}<extra></extra>",
        },
      ],
      baseLayout({
        margin: { t: 20, r: 24, b: 56, l: 155 },
        xaxis: { side: "bottom" },
        yaxis: { autorange: "reversed" },
      }),
      PLOT_CFG
    );
  }

  function renderOverview() {
    const st = SUMMARY.estatisticas_artigo;
    const kpis = [
      { label: "Média TCTA-DNN (FCNN)", value: fmtPct(st.Fcnn.media), cls: "pos", sub: `DP: ${st.Fcnn.std.toFixed(2)}% • ${st.Fcnn.vitorias_primeiro_lugar} vitórias em 1º` },
      { label: "Média TCTA-LSTM", value: fmtPct(st.Lstm.media), cls: "pos", sub: `DP: ${st.Lstm.std.toFixed(2)}% • ${st.Lstm.vitorias_vs_buyhold}/20 acima do Buy & Hold` },
      { label: "Média s/ Outliers (LSTM)", value: fmtPct(st.Lstm.media_sem_outliers), cls: "pos", sub: `DNN s/ outliers: ${fmtPct(st.Fcnn.media_sem_outliers)}` },
      { label: "Média Buy & Hold", value: fmtPct(st.BuyHold.media), cls: st.BuyHold.media >= 0 ? "pos" : "neg", sub: `MACD: ${fmtPct(st.MACD.media)} • Bollinger: ${fmtPct(st.Bollinger.media)}` },
      { label: "Ativos da Pesquisa", value: `${MANIFEST.total_ativos}`, cls: "", sub: `${MANIFEST.ativos_csv_disponiveis} com CSV 2010–2021 cacheado` },
    ];
    document.getElementById("kpi-overview").innerHTML = kpis
      .map((k) => `<div class="kpi"><div class="kpi-label">${k.label}</div><div class="kpi-value ${k.cls}">${k.value}</div><div class="kpi-sub">${k.sub}</div></div>`)
      .join("");

    const tracesBox = STRAT_ORDER.map((id) => ({
      type: "box",
      name: STRAT_LABELS[id],
      y: SUMMARY.tabela_artigo.map((r) => (state.unit === "pct" ? r.retornos_pct[id] : r.saldos_rs[id])),
      text: SUMMARY.tabela_artigo.map((r) => r.sigla),
      hovertemplate: "<b>%{text}</b><br>%{fullData.name}: %{y:.2f}<extra></extra>",
      marker: { color: STRAT_COLORS[id], size: 5 },
      boxpoints: "all",
      jitter: 0.35,
      pointpos: -1.4,
    }));
    Plotly.newPlot(
      "chart-boxplot",
      tracesBox,
      baseLayout({
        showlegend: false,
        margin: { t: 18, r: 16, b: 60, l: 64 },
        yaxis: {
          title: state.unit === "pct" ? "Retorno (%)" : "Saldo Final (R$)",
          gridcolor: cssVar("--border"),
          zeroline: true,
          zerolinecolor: cssVar("--text-muted"),
        },
      }),
      PLOT_CFG
    );

    const labels = STRAT_ORDER.map((id) => STRAT_LABELS[id]);
    Plotly.newPlot(
      "chart-means",
      [
        { type: "bar", name: "Média (20 ativos)", x: labels, y: STRAT_ORDER.map((id) => st[id].media), marker: { color: "#1d4ed8" }, text: STRAT_ORDER.map((id) => fmtPct(st[id].media)), textposition: "outside" },
        { type: "bar", name: "Sem outliers (16 ativos)", x: labels, y: STRAT_ORDER.map((id) => st[id].media_sem_outliers), marker: { color: "#0d9488" }, text: STRAT_ORDER.map((id) => fmtPct(st[id].media_sem_outliers)), textposition: "outside" },
      ],
      baseLayout({
        barmode: "group",
        margin: { t: 36, r: 16, b: 60, l: 56 },
        yaxis: { title: "Retorno Médio (%)", gridcolor: cssVar("--border"), zeroline: true, zerolinecolor: cssVar("--text-muted") },
      }),
      PLOT_CFG
    );

    renderSectorHeatmap();
    renderOverviewTable();
  }

  function renderOverviewTable() {
    const tbody = document.querySelector("#table-overview tbody");
    const rows = getFilteredOverviewRows();
    tbody.innerHTML = rows
      .map((r) => {
        const cols = ["BuyHold", "Fcnn", "Lstm", "MACD", "Bollinger"]
          .map((id) => {
            const val = state.unit === "pct" ? r.retornos_pct[id] : r.saldos_rs[id];
            const txt = state.unit === "pct" ? fmtPct(val) : fmtIntRs(val);
            const cls = r.vencedor === id ? "winner" : state.unit === "pct" ? (val >= 0 ? "pos" : "neg") : "";
            return `<td class="${cls}">${txt}</td>`;
          })
          .join("");
        const csvBadge = r.disponivel_csv
          ? r.usou_alias
            ? `<span class="chip warn">Alias: ${r.ticker_yahoo.replace(".SA", "")}</span>`
            : `<span class="chip ok">Disponível</span>`
          : `<span class="chip bad">Só artigo</span>`;
        return `<tr>
          <td class="left"><a href="#" data-jump="${r.ticker}" style="color:var(--accent);font-weight:700;text-decoration:none;">${r.ticker}</a></td>
          <td class="left" style="color:var(--text-muted)">${r.setor}</td>
          ${cols}
          <td class="left"><strong>${STRAT_LABELS[r.vencedor]}</strong></td>
          <td class="left">${csvBadge}</td>
        </tr>`;
      })
      .join("");

    tbody.querySelectorAll("a[data-jump]").forEach((a) => {
      a.addEventListener("click", (e) => {
        e.preventDefault();
        state.selectedTicker = a.dataset.jump;
        document.getElementById("select-stock").value = state.selectedTicker;
        switchTab("stock");
      });
    });
  }

  // -------------------------------------------------------------------------
  // TAB 2: STOCK EXPLORER (Pacotes A.1 e A.2)
  // -------------------------------------------------------------------------
  function initStockControls() {
    const sel = document.getElementById("select-stock");
    SUMMARY.tabela_artigo.forEach((r) => {
      const opt = document.createElement("option");
      opt.value = r.ticker;
      opt.textContent = `${r.ticker} — ${r.setor}${r.disponivel_csv ? "" : " (só artigo)"}`;
      sel.appendChild(opt);
    });
    sel.value = state.selectedTicker;
    sel.addEventListener("change", () => {
      state.selectedTicker = sel.value;
      syncUrlState();
      renderStockExplorer();
    });

    const sigSel = document.getElementById("select-signal-strategy");
    sigSel.addEventListener("change", () => {
      state.signalStrategy = sigSel.value;
      renderSignalsChart(STOCKS[state.selectedTicker]);
    });

    const bollChk = document.getElementById("toggle-bollinger");
    bollChk.addEventListener("change", () => {
      state.showBollinger = bollChk.checked;
      renderSignalsChart(STOCKS[state.selectedTicker]);
    });

    const opsSel = document.getElementById("select-ops-strategy");
    opsSel.addEventListener("change", () => {
      state.opsStrategy = opsSel.value;
      renderOpsTable(STOCKS[state.selectedTicker]);
    });

    document.getElementById("btn-export-ops").addEventListener("click", () => {
      const d = STOCKS[state.selectedTicker];
      const ops = d?.reexecucao?.operacoes?.[state.opsStrategy] || [];
      const head = ["Data", "Operacao", "Preco", "Quantidade", "Saldo_Caixa", "Estado", "Motivo"];
      const data = ops.map((op) => [op.data, op.tipo, op.preco, op.qtd, op.saldo, op.estado, op.motivo]);
      exportarCSV(`operacoes_${d.sigla}_${state.opsStrategy}.csv`, head, data);
    });
  }

  function renderSignalsChart(d) {
    const r = d?.reexecucao;
    if (!r) return;

    const priceMap = {};
    r.serie_teste.datas.forEach((dt, i) => { priceMap[dt] = r.serie_teste.fechamento[i]; });
    const tradePrices = r.datas_trade.map((dt) => priceMap[dt] ?? null);

    const traces = [
      {
        type: "scatter",
        mode: "lines",
        name: `${d.sigla} (Fechamento)`,
        x: r.datas_trade,
        y: tradePrices,
        line: { color: cssVar("--text"), width: 1.6 },
      },
    ];

    if (state.showBollinger && r.bollinger_bandas) {
      traces.push({
        type: "scatter",
        mode: "lines",
        name: "Banda Superior",
        x: r.datas_trade,
        y: r.bollinger_bandas.superior,
        line: { color: "rgba(220, 38, 38, 0.55)", width: 1, dash: "dot" },
        hoverinfo: "skip",
      });
      traces.push({
        type: "scatter",
        mode: "lines",
        name: "Banda Inferior",
        x: r.datas_trade,
        y: r.bollinger_bandas.inferior,
        fill: "tonexty",
        fillcolor: "rgba(148, 163, 184, 0.12)",
        line: { color: "rgba(13, 148, 136, 0.55)", width: 1, dash: "dot" },
        hoverinfo: "skip",
      });
      traces.push({
        type: "scatter",
        mode: "lines",
        name: "MA5",
        x: r.datas_trade,
        y: r.bollinger_bandas.media,
        line: { color: "rgba(148, 163, 184, 0.8)", width: 1, dash: "dash" },
        hoverinfo: "skip",
      });
    }

    const ops = r.operacoes?.[state.signalStrategy] || [];
    const buys = ops.filter((o) => o.tipo.startsWith("COMPRA"));
    const sells = ops.filter((o) => o.tipo.startsWith("VENDA"));

    if (buys.length) {
      traces.push({
        type: "scatter",
        mode: "markers",
        name: `Compra / Fecha Short (${buys.length})`,
        x: buys.map((o) => o.data),
        y: buys.map((o) => o.preco),
        text: buys.map((o) => `${o.tipo}<br>R$ ${o.preco.toFixed(2)}`),
        hovertemplate: "%{x}<br>%{text}<extra></extra>",
        marker: { symbol: "triangle-up", size: 9, color: "#0d9488", line: { color: "#fff", width: 0.7 } },
      });
    }
    if (sells.length) {
      traces.push({
        type: "scatter",
        mode: "markers",
        name: `Venda / Short (${sells.length})`,
        x: sells.map((o) => o.data),
        y: sells.map((o) => o.preco),
        text: sells.map((o) => `${o.tipo}<br>R$ ${o.preco.toFixed(2)}`),
        hovertemplate: "%{x}<br>%{text}<extra></extra>",
        marker: { symbol: "triangle-down", size: 9, color: "#dc2626", line: { color: "#fff", width: 0.7 } },
      });
    }

    Plotly.newPlot(
      "chart-signals",
      traces,
      baseLayout({
        hovermode: "x unified",
        yaxis: { title: "Preço (R$)", gridcolor: cssVar("--border") },
        margin: { t: 42, r: 18, b: 44, l: 60 },
      }),
      PLOT_CFG
    );
  }

  function renderDrawdownAndRisk(d) {
    const r = d?.reexecucao;
    if (!r) return;

    const ddTraces = STRAT_ORDER.filter((id) => r.curvas[id]).map((id) => ({
      type: "scatter",
      mode: "lines",
      name: STRAT_LABELS[id],
      x: r.datas_trade,
      y: calcDrawdownSeries(r.curvas[id]),
      line: { color: STRAT_COLORS[id], width: 1.8 },
    }));
    Plotly.newPlot(
      "chart-drawdown",
      ddTraces,
      baseLayout({
        hovermode: "x unified",
        yaxis: { title: "Drawdown (%)", gridcolor: cssVar("--border"), ticksuffix: "%" },
        margin: { t: 40, r: 16, b: 44, l: 58 },
      }),
      PLOT_CFG
    );

    document.querySelector("#table-stock-risk tbody").innerHTML = STRAT_ORDER
      .filter((id) => r.metricas[id])
      .map((id) => {
        const m = r.metricas[id];
        return `<tr>
          <td class="left"><strong style="color:${STRAT_COLORS[id]}">●</strong> ${STRAT_LABELS[id]}</td>
          <td class="${m.retorno_pct >= 0 ? "pos" : "neg"}">${fmtPct(m.retorno_pct)}</td>
          <td>${m.volatilidade_anual_pct.toFixed(1)}%</td>
          <td class="${m.sharpe >= 0 ? "pos" : "neg"}">${m.sharpe.toFixed(2)}</td>
          <td class="neg">${fmtPct(m.max_drawdown_pct)}</td>
          <td>${m.num_operacoes}</td>
          <td>${fmtRs(m.taxas_pagas)}</td>
        </tr>`;
      })
      .join("");
  }

  function renderStockExplorer() {
    const d = STOCKS[state.selectedTicker];
    const chip = document.getElementById("stock-status-chip");
    const note = document.getElementById("stock-note");

    if (d.disponivel_csv) {
      chip.textContent = d.usou_alias ? `CSV via alias ${d.ticker_yahoo}` : "CSV 2010–2021 + pesos .h5";
      chip.className = d.usou_alias ? "chip warn" : "chip ok";
      note.style.display = d.usou_alias ? "block" : "none";
      if (d.usou_alias) {
        note.innerHTML = `<strong>Ticker atualizado na B3:</strong> O histórico 2010–2021 de <span class="code-inline">${d.ticker}</span> foi recuperado via código sucessor <span class="code-inline">${d.ticker_yahoo}</span> no Yahoo Finance.`;
      }
    } else {
      chip.textContent = "Apenas resultados oficiais do artigo";
      chip.className = "chip bad";
      note.style.display = "block";
      note.innerHTML = `<strong>Série indisponível no Yahoo Finance em 2026:</strong> ${d.motivo_indisponivel || "Ativo deslistado."} Os valores oficiais das Tabelas 3 e 4 do artigo continuam exibidos abaixo.`;
    }

    const r = d.reexecucao;
    document.getElementById("kpi-stock").innerHTML = STRAT_ORDER.map((id) => {
      const art = d.artigo_retornos_pct[id];
      const rx = r?.metricas?.[id];
      const sub = rx
        ? `Reexec: ${fmtPct(rx.retorno_pct)} • ${rx.num_operacoes} ops${rx.acuracia_tendencia_pct != null ? ` • Acc ${rx.acuracia_tendencia_pct}%` : ""}`
        : `Artigo: ${fmtIntRs(d.artigo_saldos_rs[id])}`;
      return `<div class="kpi"><div class="kpi-label">${STRAT_LABELS[id]} (Artigo)</div><div class="kpi-value ${art >= 0 ? "pos" : "neg"}">${fmtPct(art)}</div><div class="kpi-sub">${sub}</div></div>`;
    }).join("");

    if (!r) {
      ["chart-equity", "chart-signals", "chart-drawdown", "chart-trends", "chart-roc-profile", "chart-history"].forEach((id) => {
        Plotly.purge(id);
        document.getElementById(id).innerHTML =
          `<div style="padding:48px 20px;text-align:center;color:var(--text-muted)">Série histórica bruta indisponível no Yahoo Finance para ${d.ticker}. Selecione outro ativo com badge <strong>Disponível</strong> para explorar gráficos diários e operações.</div>`;
      });
      document.querySelector("#table-stock-risk tbody").innerHTML = `<tr><td colspan="7" class="left" style="color:var(--text-muted)">Indisponível para este ativo.</td></tr>`;
      document.querySelector("#table-ops tbody").innerHTML = `<tr><td colspan="7" class="left" style="color:var(--text-muted)">Sem operações recalculadas para este ativo.</td></tr>`;
      return;
    }

    const eqTraces = STRAT_ORDER.filter((id) => r.curvas[id]).map((id) => ({
      type: "scatter",
      mode: "lines",
      name: `${STRAT_LABELS[id]} (${fmtPct(r.metricas[id].retorno_pct)})`,
      x: r.datas_trade,
      y: r.curvas[id],
      line: { color: STRAT_COLORS[id], width: id === "BuyHold" ? 1.8 : 2.3, dash: id === "BuyHold" ? "dot" : "solid" },
    }));
    Plotly.newPlot(
      "chart-equity",
      eqTraces,
      baseLayout({
        hovermode: "x unified",
        yaxis: { title: "Patrimônio (R$)", gridcolor: cssVar("--border") },
        margin: { t: 40, r: 18, b: 44, l: 68 },
      }),
      PLOT_CFG
    );

    renderSignalsChart(d);
    renderDrawdownAndRisk(d);

    const st = r.serie_teste;
    const trendNames = { U: "Alta (U)", C: "Constante (C)", D: "Baixa (D)" };
    const trLine = {
      type: "scatter",
      mode: "lines",
      name: "Fechamento",
      x: st.datas,
      y: st.fechamento,
      line: { color: cssVar("--text-muted"), width: 1.2 },
      hoverinfo: "skip",
    };
    const trPts = CLASS_ORDER.map((cls) => {
      const xs = [], ys = [];
      for (let i = 0; i < st.datas.length; i++) {
        if (st.tendencia[i] === cls) { xs.push(st.datas[i]); ys.push(st.fechamento[i]); }
      }
      return { type: "scatter", mode: "markers", name: trendNames[cls], x: xs, y: ys, marker: { color: CLASS_COLORS[cls], size: 5.5 } };
    });
    Plotly.newPlot(
      "chart-trends",
      [trLine, ...trPts],
      baseLayout({ yaxis: { title: "Preço de Fechamento (R$)", gridcolor: cssVar("--border") }, margin: { t: 40, r: 16, b: 44, l: 58 } }),
      PLOT_CFG
    );

    const xRoc = ["ROC0", "ROC1", "ROC2", "ROC3", "ROC4"];
    const rocTraces = [];
    CLASS_ORDER.forEach((cls) => {
      const pr = r.perfis_roc[cls];
      const fillCol = cls === "U" ? "rgba(13,148,136,0.14)" : cls === "D" ? "rgba(220,38,38,0.14)" : "rgba(148,163,184,0.18)";
      rocTraces.push({ type: "scatter", mode: "lines", x: xRoc, y: pr.p75, line: { width: 0 }, showlegend: false, hoverinfo: "skip" });
      rocTraces.push({ type: "scatter", mode: "lines", x: xRoc, y: pr.p25, fill: "tonexty", fillcolor: fillCol, line: { width: 0 }, showlegend: false, hoverinfo: "skip" });
      rocTraces.push({ type: "scatter", mode: "lines+markers", name: `${trendNames[cls]} (n=${pr.contagem_treino})`, x: xRoc, y: pr.media, line: { color: CLASS_COLORS[cls], width: 2.5 }, marker: { size: 7 } });
    });
    Plotly.newPlot(
      "chart-roc-profile",
      rocTraces,
      baseLayout({ yaxis: { title: "Variação % vs. Dia 0", gridcolor: cssVar("--border"), zeroline: true }, margin: { t: 40, r: 16, b: 44, l: 58 } }),
      PLOT_CFG
    );

    Plotly.newPlot(
      "chart-history",
      [{ type: "scatter", mode: "lines", name: d.sigla, x: r.historico_semanal.datas, y: r.historico_semanal.fechamento, line: { color: cssVar("--accent"), width: 1.8 }, fill: "tozeroy", fillcolor: "rgba(29,78,216,0.08)" }],
      baseLayout({
        showlegend: false,
        margin: { t: 18, r: 16, b: 40, l: 58 },
        yaxis: { title: "Preço (R$)", gridcolor: cssVar("--border") },
        shapes: [{ type: "rect", xref: "x", yref: "paper", x0: "2020-01-16", x1: "2021-06-21", y0: 0, y1: 1, fillcolor: "rgba(13, 148, 136, 0.12)", line: { width: 0 } }],
      }),
      PLOT_CFG
    );

    renderOpsTable(d);
  }

  function renderOpsTable(d) {
    const tbody = document.querySelector("#table-ops tbody");
    const ops = d?.reexecucao?.operacoes?.[state.opsStrategy] || [];
    if (!ops.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="left" style="color:var(--text-muted)">Nenhuma operação registrada para ${STRAT_LABELS[state.opsStrategy]}.</td></tr>`;
      return;
    }
    const estadoTxt = { 1: "Comprado (+1)", 0: "Neutro (0)", "-1": "Vendido (-1)" };
    tbody.innerHTML = ops
      .map((op) => {
        const isBuy = op.tipo.startsWith("COMPRA");
        return `<tr>
          <td class="left">${op.data}</td>
          <td class="left" style="font-weight:600;color:${isBuy ? "var(--pos)" : "var(--neg)"}">${op.tipo}</td>
          <td>${op.preco.toFixed(2)}</td>
          <td>${op.qtd.toFixed(2)}</td>
          <td>${fmtRs(op.saldo)}</td>
          <td class="left">${estadoTxt[op.estado] ?? op.estado}</td>
          <td class="left" style="color:var(--text-muted)">${op.motivo}</td>
        </tr>`;
      })
      .join("");
  }

  // -------------------------------------------------------------------------
  // TAB 3: ACCURACY & HIT-RATE (Pacotes A.4, B.2 e B.3)
  // -------------------------------------------------------------------------
  function initAccuracyControls() {
    const sel = document.getElementById("select-acc-scope");
    (SUMMARY.acuracia_resumo || []).forEach((r) => {
      const opt = document.createElement("option");
      opt.value = r.ticker;
      opt.textContent = `${r.ticker} — ${r.setor}`;
      sel.appendChild(opt);
    });
    sel.addEventListener("change", () => {
      state.accScope = sel.value;
      renderScopedAccuracyBlocks();
    });

    const slider = document.getElementById("slider-conf");
    const lbl = document.getElementById("slider-conf-label");
    slider.addEventListener("input", () => {
      const raw = Number(slider.value);
      // Limiares existentes no JSON: 0, 40, 50, 60, 70, 80, 90
      const snap = raw === 0 ? 0 : raw < 40 ? 40 : raw;
      state.confThreshold = snap;
      lbl.textContent = snap === 0 ? "0% (todos)" : `≥ ${snap}%`;
      renderConfidenceSection();
    });

    document.getElementById("btn-export-accuracy").addEventListener("click", () => {
      const rows = SUMMARY.acuracia_resumo || [];
      const head = ["Ativo", "Dias", "Base_C_pct", "FCNN_Acc_pct", "FCNN_Bal_pct", "FCNN_Dir1d_pct", "FCNN_Dir5d_pct", "LSTM_Acc_pct", "LSTM_Bal_pct", "LSTM_Dir1d_pct", "LSTM_Dir5d_pct", "FCNN_Colapsou", "LSTM_Colapsou"];
      const data = rows.map((r) => [
        r.ticker, r.total_dias, r.baseline_c_pct, r.fcnn_acc_pct, r.fcnn_bal_pct,
        r.fcnn_dir_1d?.pct_ativos ?? "", r.fcnn_dir_5d?.pct_ativos ?? "",
        r.lstm_acc_pct, r.lstm_bal_pct,
        r.lstm_dir_1d?.pct_ativos ?? "", r.lstm_dir_5d?.pct_ativos ?? "",
        r.fcnn_colapsou ? r.fcnn_classe_unica : "Nao",
        r.lstm_colapsou ? r.lstm_classe_unica : "Nao",
      ]);
      exportarCSV("tcta_acuracia_previsoes.csv", head, data);
    });
  }

  function metricsFromMatrix(cm) {
    const out = { distReal: {}, distPrev: {}, porClasse: {} };
    CLASS_ORDER.forEach((cls, i) => {
      const sup = cm[i].reduce((a, b) => a + b, 0);
      const prev = cm.reduce((a, row) => a + row[i], 0);
      const tp = cm[i][i];
      const prec = prev > 0 ? (tp / prev) * 100 : 0;
      const rec = sup > 0 ? (tp / sup) * 100 : 0;
      const f1 = prec + rec > 0 ? (2 * prec * rec) / (prec + rec) : 0;
      out.distReal[cls] = sup;
      out.distPrev[cls] = prev;
      out.porClasse[cls] = { precisao_pct: +prec.toFixed(1), recall_pct: +rec.toFixed(1), f1_pct: +f1.toFixed(1) };
    });
    return out;
  }

  function getScopedMatrix(nome) {
    return state.accScope === "ALL"
      ? SUMMARY.acuracia_global?.[nome]?.matriz_confusao
      : STOCKS[state.accScope]?.reexecucao?.acertos?.[nome]?.matriz_confusao;
  }

  function renderConfusionMatrices() {
    const labels = ["U (Alta)", "C (Const.)", "D (Baixa)"];
    ["Fcnn", "Lstm"].forEach((nome) => {
      const matrix = getScopedMatrix(nome);
      const targetId = nome === "Fcnn" ? "chart-cm-fcnn" : "chart-cm-lstm";
      if (!matrix) {
        Plotly.purge(targetId);
        document.getElementById(targetId).innerHTML = `<div style="padding:40px;text-align:center;color:var(--text-muted)">Matriz indisponível para esta seleção.</div>`;
        return;
      }
      const zPct = matrix.map((row) => {
        const s = row.reduce((a, b) => a + b, 0) || 1;
        return row.map((v) => +(v / s * 100).toFixed(1));
      });
      const textGrid = matrix.map((row, i) => row.map((v, j) => `${v}<br>(${zPct[i][j]}%)`));
      Plotly.newPlot(
        targetId,
        [{
          type: "heatmap",
          z: zPct,
          x: labels,
          y: labels,
          text: textGrid,
          texttemplate: "%{text}",
          textfont: { size: 12 },
          colorscale: nome === "Fcnn"
            ? [[0, state.dark ? "#1e293b" : "#f8fafc"], [0.5, "#5eead4"], [1, "#0f766e"]]
            : [[0, state.dark ? "#1e293b" : "#f8fafc"], [0.5, "#93c5fd"], [1, "#1d4ed8"]],
          showscale: false,
          hovertemplate: "Real: %{y}<br>Previsto: %{x}<br>%{z:.1f}% da classe real<extra></extra>",
        }],
        baseLayout({ margin: { t: 18, r: 16, b: 48, l: 78 }, xaxis: { title: "Previsto", side: "bottom" }, yaxis: { title: "Real (K-Means)", autorange: "reversed" } }),
        PLOT_CFG
      );
    });
  }

  function renderPrf1AndBias() {
    const cmF = getScopedMatrix("Fcnn");
    const cmL = getScopedMatrix("Lstm");
    if (!cmF || !cmL) return;
    const mF = metricsFromMatrix(cmF);
    const mL = metricsFromMatrix(cmL);
    const xLbl = CLASS_ORDER.map((c) => CLASS_LABELS[c]);

    Plotly.newPlot(
      "chart-prf1",
      [
        { type: "bar", name: "FCNN Precisão", x: xLbl, y: CLASS_ORDER.map((c) => mF.porClasse[c].precisao_pct), marker: { color: "#14b8a6" } },
        { type: "bar", name: "FCNN Recall", x: xLbl, y: CLASS_ORDER.map((c) => mF.porClasse[c].recall_pct), marker: { color: "#0f766e" } },
        { type: "bar", name: "FCNN F1", x: xLbl, y: CLASS_ORDER.map((c) => mF.porClasse[c].f1_pct), marker: { color: "#0d9488" } },
        { type: "bar", name: "LSTM F1", x: xLbl, y: CLASS_ORDER.map((c) => mL.porClasse[c].f1_pct), marker: { color: "#2563eb" } },
      ],
      baseLayout({ barmode: "group", yaxis: { title: "%", range: [0, 100], gridcolor: cssVar("--border") }, margin: { t: 40, r: 16, b: 48, l: 50 } }),
      PLOT_CFG
    );

    const totR = CLASS_ORDER.reduce((a, c) => a + mF.distReal[c], 0) || 1;
    const totF = CLASS_ORDER.reduce((a, c) => a + mF.distPrev[c], 0) || 1;
    const totL = CLASS_ORDER.reduce((a, c) => a + mL.distPrev[c], 0) || 1;
    Plotly.newPlot(
      "chart-dist-bias",
      [
        { type: "bar", name: "Real (K-Means)", x: xLbl, y: CLASS_ORDER.map((c) => +(mF.distReal[c] / totR * 100).toFixed(1)), marker: { color: "#64748b" } },
        { type: "bar", name: "Previsto FCNN", x: xLbl, y: CLASS_ORDER.map((c) => +(mF.distPrev[c] / totF * 100).toFixed(1)), marker: { color: "#0d9488" } },
        { type: "bar", name: "Previsto LSTM", x: xLbl, y: CLASS_ORDER.map((c) => +(mL.distPrev[c] / totL * 100).toFixed(1)), marker: { color: "#2563eb" } },
      ],
      baseLayout({ barmode: "group", yaxis: { title: "Participação (%)", range: [0, 100], gridcolor: cssVar("--border") }, margin: { t: 40, r: 16, b: 48, l: 54 } }),
      PLOT_CFG
    );
  }

  function renderConfidenceSection() {
    const srcF = state.accScope === "ALL"
      ? SUMMARY.curva_confianca_global?.Fcnn || []
      : STOCKS[state.accScope]?.reexecucao?.curva_confianca?.Fcnn || [];
    const srcL = state.accScope === "ALL"
      ? SUMMARY.curva_confianca_global?.Lstm || []
      : STOCKS[state.accScope]?.reexecucao?.curva_confianca?.Lstm || [];

    const pick = (arr) => arr.find((x) => x.limiar_pct === state.confThreshold) || arr[0] || {};
    const pf = pick(srcF);
    const pl = pick(srcL);

    document.getElementById("kpi-conf").innerHTML = [
      { label: `FCNN (conf ≥ ${state.confThreshold}%)`, value: pf.acerto_5d_pct != null ? `${pf.acerto_5d_pct.toFixed(1)}%` : "—", cls: (pf.acerto_5d_pct ?? 0) >= 50 ? "pos" : "neg", sub: `1d: ${pf.acerto_1d_pct ?? "—"}% • ${pf.sinais ?? 0} sinais (${pf.cobertura_pct ?? 0}%)` },
      { label: `LSTM (conf ≥ ${state.confThreshold}%)`, value: pl.acerto_5d_pct != null ? `${pl.acerto_5d_pct.toFixed(1)}%` : "—", cls: (pl.acerto_5d_pct ?? 0) >= 50 ? "pos" : "neg", sub: `1d: ${pl.acerto_1d_pct ?? "—"}% • ${pl.sinais ?? 0} sinais (${pl.cobertura_pct ?? 0}%)` },
      { label: "Cobertura FCNN", value: `${pf.cobertura_pct ?? 0}%`, cls: "", sub: "Dos sinais U/D mantidos" },
      { label: "Cobertura LSTM", value: `${pl.cobertura_pct ?? 0}%`, cls: "", sub: "Dos sinais U/D mantidos" },
    ].map((k) => `<div class="kpi"><div class="kpi-label">${k.label}</div><div class="kpi-value ${k.cls}">${k.value}</div><div class="kpi-sub">${k.sub}</div></div>`).join("");

    const xs = srcF.map((x) => (x.limiar_pct === 0 ? "0%" : `≥${x.limiar_pct}%`));
    Plotly.newPlot(
      "chart-conf-curve",
      [
        { type: "scatter", mode: "lines+markers", name: "FCNN Acerto 5d (%)", x: xs, y: srcF.map((x) => x.acerto_5d_pct), line: { color: "#0d9488", width: 2.5 }, marker: { size: 7 } },
        { type: "scatter", mode: "lines+markers", name: "LSTM Acerto 5d (%)", x: xs, y: srcL.map((x) => x.acerto_5d_pct), line: { color: "#2563eb", width: 2.5 }, marker: { size: 7 } },
        { type: "bar", name: "Cobertura FCNN (%)", x: xs, y: srcF.map((x) => x.cobertura_pct), yaxis: "y2", opacity: 0.22, marker: { color: "#0d9488" } },
        { type: "bar", name: "Cobertura LSTM (%)", x: xs, y: srcL.map((x) => x.cobertura_pct), yaxis: "y2", opacity: 0.22, marker: { color: "#2563eb" } },
      ],
      baseLayout({
        barmode: "group",
        yaxis: { title: "Acerto direcional 5d (%)", range: [30, 80], gridcolor: cssVar("--border") },
        yaxis2: { title: "Cobertura (%)", overlaying: "y", side: "right", range: [0, 105], showgrid: false },
        shapes: [{ type: "line", xref: "paper", x0: 0, x1: 1, y0: 50, y1: 50, line: { color: "#94a3b8", dash: "dot", width: 1.4 } }],
        margin: { t: 40, r: 54, b: 48, l: 56 },
      }),
      PLOT_CFG
    );
  }

  function renderMarkovTransitions() {
    const src = state.accScope === "ALL"
      ? SUMMARY.transicoes_globais || {}
      : STOCKS[state.accScope]?.reexecucao?.transicoes || {};
    const labels = ["U", "C", "D"];
    [
      ["Real", "chart-trans-real", [[0, state.dark ? "#1e293b" : "#f8fafc"], [1, "#475569"]]],
      ["Fcnn", "chart-trans-fcnn", [[0, state.dark ? "#1e293b" : "#f8fafc"], [1, "#0f766e"]]],
      ["Lstm", "chart-trans-lstm", [[0, state.dark ? "#1e293b" : "#f8fafc"], [1, "#1d4ed8"]]],
    ].forEach(([key, divId, cscale]) => {
      const m = src[key];
      if (!m) {
        Plotly.purge(divId);
        return;
      }
      const text = m.probabilidades_pct.map((row) => row.map((v) => `${v.toFixed(1)}%`));
      Plotly.newPlot(
        divId,
        [{
          type: "heatmap",
          z: m.probabilidades_pct,
          x: labels,
          y: labels,
          text,
          texttemplate: "%{text}",
          colorscale: cscale,
          zmin: 0,
          zmax: 100,
          showscale: false,
          hovertemplate: "De %{y} → Para %{x}: %{text}<extra></extra>",
        }],
        baseLayout({ margin: { t: 10, r: 10, b: 40, l: 42 }, xaxis: { title: "t+1", side: "bottom" }, yaxis: { title: "t", autorange: "reversed" } }),
        PLOT_CFG
      );
    });
  }

  function renderScopedAccuracyBlocks() {
    renderConfusionMatrices();
    renderPrf1AndBias();
    renderConfidenceSection();
    renderMarkovTransitions();
  }

  function renderAccuracy() {
    const g = SUMMARY.acuracia_global || {};
    const gb = SUMMARY.direcional_baselines || {};
    const gf = g.Fcnn || {};
    const gl = g.Lstm || {};
    const rows = SUMMARY.acuracia_resumo || [];

    document.getElementById("kpi-accuracy").innerHTML = [
      { label: "Acurácia Classe — FCNN", value: gf.acuracia_classe_pct != null ? `${gf.acuracia_classe_pct.toFixed(1)}%` : "—", cls: gf.acuracia_classe_pct > gf.baseline_sempre_c_pct ? "pos" : "", sub: `${(gf.acertos_classe || 0).toLocaleString("pt-BR")} / ${(gf.total_dias || 0).toLocaleString("pt-BR")} dias • Bal: ${gf.acuracia_balanceada_pct ?? "—"}%` },
      { label: "Acurácia Classe — LSTM", value: gl.acuracia_classe_pct != null ? `${gl.acuracia_classe_pct.toFixed(1)}%` : "—", cls: gl.acuracia_classe_pct > gl.baseline_sempre_c_pct ? "pos" : "", sub: `${(gl.acertos_classe || 0).toLocaleString("pt-BR")} / ${(gl.total_dias || 0).toLocaleString("pt-BR")} dias • Bal: ${gl.acuracia_balanceada_pct ?? "—"}%` },
      { label: 'Baseline "Sempre C"', value: gf.baseline_sempre_c_pct != null ? `${gf.baseline_sempre_c_pct.toFixed(1)}%` : "—", cls: "", sub: "Acerta apenas classe Constant" },
      { label: "Dir. Ativo (FCNN) 1d / 5d", value: `${gf.direcional_1d?.pct_ativos ?? "—"}% / ${gf.direcional_5d?.pct_ativos ?? "—"}%`, cls: (gf.direcional_5d?.pct_ativos ?? 0) >= 50 ? "pos" : "neg", sub: `${gf.direcional_1d?.total_ativos ?? 0} sinais U/D emitidos` },
      { label: "Dir. Ativo (LSTM) 1d / 5d", value: `${gl.direcional_1d?.pct_ativos ?? "—"}% / ${gl.direcional_5d?.pct_ativos ?? "—"}%`, cls: (gl.direcional_5d?.pct_ativos ?? 0) >= 50 ? "pos" : "neg", sub: `${gl.direcional_1d?.total_ativos ?? 0} sinais U/D emitidos` },
    ].map((k) => `<div class="kpi"><div class="kpi-label">${k.label}</div><div class="kpi-value ${k.cls}">${k.value}</div><div class="kpi-sub">${k.sub}</div></div>`).join("");

    renderScopedAccuracyBlocks();

    const xLabels = rows.map((r) => r.sigla);
    Plotly.newPlot(
      "chart-acc-by-stock",
      [
        { type: "bar", name: "FCNN", x: xLabels, y: rows.map((r) => r.fcnn_acc_pct), marker: { color: "#0d9488" } },
        { type: "bar", name: "LSTM", x: xLabels, y: rows.map((r) => r.lstm_acc_pct), marker: { color: "#2563eb" } },
        { type: "scatter", mode: "lines+markers", name: 'Baseline "C"', x: xLabels, y: rows.map((r) => r.baseline_c_pct), line: { color: "#94a3b8", dash: "dash", width: 2 }, marker: { size: 5 } },
      ],
      baseLayout({ barmode: "group", yaxis: { title: "Acurácia (%)", range: [0, 100], gridcolor: cssVar("--border") }, margin: { t: 40, r: 16, b: 56, l: 54 } }),
      PLOT_CFG
    );

    const dirNames = ["TCTA-DNN (FCNN)", "TCTA-LSTM", "MACD (EMA5/10)", "Bollinger (5, 1.5σ)"];
    const dirSrc = [gf, gl, gb.MACD || {}, gb.Bollinger || {}];
    Plotly.newPlot(
      "chart-dir-hitrate",
      [
        { type: "bar", name: "1 pregão (t → t+1)", x: dirNames, y: dirSrc.map((s) => s.direcional_1d?.pct_ativos ?? 0), marker: { color: "#1d4ed8" }, text: dirSrc.map((s) => `${s.direcional_1d?.pct_ativos ?? 0}%`), textposition: "outside" },
        { type: "bar", name: "5 dias (t → t+4)", x: dirNames, y: dirSrc.map((s) => s.direcional_5d?.pct_ativos ?? 0), marker: { color: "#0d9488" }, text: dirSrc.map((s) => `${s.direcional_5d?.pct_ativos ?? 0}%`), textposition: "outside" },
      ],
      baseLayout({
        barmode: "group",
        yaxis: { title: "Acerto direcional (%)", range: [0, 75], gridcolor: cssVar("--border") },
        shapes: [{ type: "line", xref: "paper", x0: 0, x1: 1, y0: 50, y1: 50, line: { color: "#94a3b8", dash: "dot", width: 1.5 } }],
        margin: { t: 40, r: 16, b: 60, l: 54 },
      }),
      PLOT_CFG
    );

    const fmtDir = (d1, d5) => `${d1?.pct_ativos != null ? `${d1.pct_ativos.toFixed(1)}%` : "—"} / ${d5?.pct_ativos != null ? `${d5.pct_ativos.toFixed(1)}%` : "—"}`;
    document.querySelector("#table-accuracy tbody").innerHTML = rows
      .map((r) => {
        const diag = [];
        if (r.fcnn_colapsou) diag.push(`<span class="chip warn">FCNN→${r.fcnn_classe_unica}</span>`);
        if (r.lstm_colapsou) diag.push(`<span class="chip warn">LSTM→${r.lstm_classe_unica}</span>`);
        if (!diag.length) diag.push(`<span class="chip ok">OK</span>`);
        return `<tr>
          <td class="left"><strong>${r.ticker}</strong></td>
          <td>${r.total_dias}</td>
          <td style="color:var(--text-muted)">${r.baseline_c_pct.toFixed(1)}%</td>
          <td class="${r.fcnn_acc_pct > r.baseline_c_pct ? "pos" : ""}">${r.fcnn_acc_pct != null ? `${r.fcnn_acc_pct.toFixed(1)}%` : "—"}</td>
          <td>${r.fcnn_bal_pct != null ? `${r.fcnn_bal_pct.toFixed(1)}%` : "—"}</td>
          <td>${fmtDir(r.fcnn_dir_1d, r.fcnn_dir_5d)}</td>
          <td class="${r.lstm_acc_pct > r.baseline_c_pct ? "pos" : ""}">${r.lstm_acc_pct != null ? `${r.lstm_acc_pct.toFixed(1)}%` : "—"}</td>
          <td>${r.lstm_bal_pct != null ? `${r.lstm_bal_pct.toFixed(1)}%` : "—"}</td>
          <td>${fmtDir(r.lstm_dir_1d, r.lstm_dir_5d)}</td>
          <td class="left">${diag.join(" ")}</td>
        </tr>`;
      })
      .join("");
  }

  // -------------------------------------------------------------------------
  // TAB 4: COMPARE & SIGNIFICANCE (Pacotes A.3 e B.1)
  // -------------------------------------------------------------------------
  function initCompareControls() {
    document.getElementById("select-audit-strategy").addEventListener("change", (e) => {
      state.auditStrategy = e.target.value;
      renderAuditChart();
    });
  }

  function renderRegimesChart() {
    const regimes = [
      { nome: "Crash COVID-19 (16/01–23/03/2020)", ini: "2020-01-16", fim: "2020-03-23" },
      { nome: "Recuperação 2020 (24/03–30/12/2020)", ini: "2020-03-24", fim: "2020-12-30" },
      { nome: "1º Sem/2021 (04/01–21/06/2021)", ini: "2021-01-04", fim: "2021-06-21" },
    ];
    const traces = STRAT_ORDER.map((id) => {
      const ys = regimes.map((reg) => {
        const rets = [];
        AVAIL_TICKERS.forEach((t) => {
          const rx = STOCKS[t].reexecucao;
          const curve = rx?.curvas?.[id];
          const dates = rx?.datas_trade;
          if (!curve || !dates) return;
          let i0 = -1, i1 = -1;
          for (let i = 0; i < dates.length; i++) {
            if (i0 === -1 && dates[i] >= reg.ini) i0 = i;
            if (dates[i] <= reg.fim) i1 = i;
          }
          if (i0 !== -1 && i1 > i0 && curve[i0] > 0) {
            rets.push((curve[i1] / curve[i0] - 1) * 100);
          }
        });
        return rets.length ? +(rets.reduce((a, b) => a + b, 0) / rets.length).toFixed(2) : 0;
      });
      return {
        type: "bar",
        name: STRAT_LABELS[id],
        x: regimes.map((r) => r.nome),
        y: ys,
        marker: { color: STRAT_COLORS[id] },
        text: ys.map((v) => fmtPct(v)),
        textposition: "outside",
      };
    });
    Plotly.newPlot(
      "chart-regimes",
      traces,
      baseLayout({
        barmode: "group",
        yaxis: { title: "Retorno médio equiponderado (%)", gridcolor: cssVar("--border"), zeroline: true, zerolinecolor: cssVar("--text-muted") },
        margin: { t: 40, r: 16, b: 56, l: 60 },
      }),
      PLOT_CFG
    );
  }

  function renderSignificanceTable() {
    const tests = SUMMARY.testes_significancia || [];
    document.querySelector("#table-sig tbody").innerHTML = tests
      .map((t) => {
        const sigChip = t.sig_5pct
          ? `<span class="chip ok">Sim (p &lt; 0,05)</span>`
          : `<span class="chip">Não</span>`;
        return `<tr>
          <td class="left"><strong>${STRAT_LABELS[t.modelo_a]}</strong> vs. ${STRAT_LABELS[t.modelo_b]}</td>
          <td class="${t.diff_media_pct >= 0 ? "pos" : "neg"}">${fmtPct(t.diff_media_pct)}</td>
          <td class="${t.diff_mediana_pct >= 0 ? "pos" : "neg"}">${fmtPct(t.diff_mediana_pct)}</td>
          <td class="${t.diff_sem_outliers_pct >= 0 ? "pos" : "neg"}">${fmtPct(t.diff_sem_outliers_pct)}</td>
          <td>${t.vitorias_a}/${t.total}</td>
          <td>${t.cohen_d.toFixed(3).replace(".", ",")}</td>
          <td>${fmtPval(t.p_wilcoxon)}</td>
          <td>${fmtPval(t.p_ttest)}</td>
          <td>${fmtPval(t.p_wilcoxon_sem_outliers)}</td>
          <td class="left">${sigChip}</td>
        </tr>`;
      })
      .join("");
  }

  function renderCompare() {
    const st = SUMMARY.estatisticas_artigo;
    Plotly.newPlot(
      "chart-risk-return",
      [{
        type: "scatter",
        mode: "markers+text",
        x: STRAT_ORDER.map((id) => st[id].std),
        y: STRAT_ORDER.map((id) => st[id].media),
        text: STRAT_ORDER.map((id) => STRAT_LABELS[id]),
        textposition: "top center",
        marker: { color: STRAT_ORDER.map((id) => STRAT_COLORS[id]), size: STRAT_ORDER.map((id) => 16 + st[id].vitorias_primeiro_lugar * 4.5), opacity: 0.9 },
        hovertemplate: "<b>%{text}</b><br>DP: %{x:.2f}%<br>Média: %{y:.2f}%<extra></extra>",
      }],
      baseLayout({ showlegend: false, xaxis: { title: "Volatilidade / Desvio Padrão (%)", gridcolor: cssVar("--border") }, yaxis: { title: "Retorno Médio (%)", gridcolor: cssVar("--border"), zeroline: true }, margin: { t: 28, r: 24, b: 50, l: 58 } }),
      PLOT_CFG
    );

    Plotly.newPlot(
      "chart-wins",
      [
        { type: "bar", name: "1º lugar no ativo", x: STRAT_ORDER.map((id) => STRAT_LABELS[id]), y: STRAT_ORDER.map((id) => st[id].vitorias_primeiro_lugar), marker: { color: "#0d9488" } },
        { type: "bar", name: "Acima do Buy & Hold", x: STRAT_ORDER.map((id) => STRAT_LABELS[id]), y: STRAT_ORDER.map((id) => st[id].vitorias_vs_buyhold ?? 0), marker: { color: "#2563eb" } },
      ],
      baseLayout({ barmode: "group", yaxis: { title: "Número de ativos (de 20)", gridcolor: cssVar("--border") }, margin: { t: 36, r: 16, b: 60, l: 56 } }),
      PLOT_CFG
    );

    renderRegimesChart();
    renderSignificanceTable();

    document.querySelector("#table-stats tbody").innerHTML = STRAT_ORDER.map((id) => {
      const s = st[id];
      return `<tr>
        <td class="left"><strong style="color:${STRAT_COLORS[id]}">●</strong> ${STRAT_LABELS[id]}</td>
        <td class="${s.media >= 0 ? "pos" : "neg"}">${fmtPct(s.media)}</td>
        <td>${s.std.toFixed(2)}%</td>
        <td class="${s.mediana >= 0 ? "pos" : "neg"}">${fmtPct(s.mediana)}</td>
        <td class="${s.media_sem_outliers >= 0 ? "pos" : "neg"}">${fmtPct(s.media_sem_outliers)}</td>
        <td>${s.std_sem_outliers.toFixed(2)}%</td>
        <td><strong>${s.vitorias_primeiro_lugar}</strong></td>
        <td>${s.vitorias_vs_buyhold != null ? `${s.vitorias_vs_buyhold}/20` : "—"}</td>
      </tr>`;
    }).join("");

    renderAuditChart();
  }

  function renderAuditChart() {
    const id = state.auditStrategy;
    const disponiveis = SUMMARY.tabela_artigo.filter((r) => STOCKS[r.ticker]?.reexecucao?.metricas?.[id]);
    Plotly.newPlot(
      "chart-audit",
      [
        { type: "bar", name: `Artigo 2021 (${STRAT_LABELS[id]})`, x: disponiveis.map((r) => r.sigla), y: disponiveis.map((r) => r.retornos_pct[id]), marker: { color: "#1d4ed8" } },
        { type: "bar", name: "Reexecução Otimizada", x: disponiveis.map((r) => r.sigla), y: disponiveis.map((r) => STOCKS[r.ticker].reexecucao.metricas[id].retorno_pct), marker: { color: "#0d9488" } },
      ],
      baseLayout({ barmode: "group", yaxis: { title: "Retorno (%)", gridcolor: cssVar("--border"), zeroline: true }, margin: { t: 40, r: 16, b: 56, l: 58 } }),
      PLOT_CFG
    );
  }

  // -------------------------------------------------------------------------
  // TAB 5: PORTFOLIO SIMULATOR (Pacote A.6)
  // -------------------------------------------------------------------------
  function initSimulatorControls() {
    const capInput = document.getElementById("sim-capital");
    const feeSel = document.getElementById("sim-fee");
    const grid = document.getElementById("sim-stocks-grid");

    grid.innerHTML = AVAIL_TICKERS.map(
      (t) => `<label class="stock-check"><input type="checkbox" value="${t}" checked /> ${t.replace(".SA", "")}</label>`
    ).join("");

    function syncCheckboxes() {
      grid.querySelectorAll('input[type="checkbox"]').forEach((chk) => {
        chk.checked = state.simTickers.includes(chk.value);
      });
    }

    grid.addEventListener("change", () => {
      const sel = [...grid.querySelectorAll('input[type="checkbox"]:checked')].map((c) => c.value);
      state.simTickers = sel;
      renderSimulator();
    });

    capInput.addEventListener("input", () => {
      const v = Number(capInput.value);
      if (v > 0) { state.simCapital = v; renderSimulator(); }
    });

    document.querySelectorAll("button[data-cap]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.simCapital = Number(btn.dataset.cap);
        capInput.value = String(state.simCapital);
        renderSimulator();
      });
    });

    feeSel.addEventListener("change", () => {
      state.simFee = Number(feeSel.value);
      renderSimulator();
    });

    document.querySelectorAll("button[data-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const p = btn.dataset.preset;
        if (p === "all") state.simTickers = [...AVAIL_TICKERS];
        else if (p === "top5_fcnn") {
          state.simTickers = [...AVAIL_TICKERS].sort((a, b) => (STOCKS[b].reexecucao.metricas.Fcnn?.retorno_pct ?? -999) - (STOCKS[a].reexecucao.metricas.Fcnn?.retorno_pct ?? -999)).slice(0, 5);
        } else if (p === "top5_lstm") {
          state.simTickers = [...AVAIL_TICKERS].sort((a, b) => (STOCKS[b].reexecucao.metricas.Lstm?.retorno_pct ?? -999) - (STOCKS[a].reexecucao.metricas.Lstm?.retorno_pct ?? -999)).slice(0, 5);
        } else if (p === "no_collapse") {
          state.simTickers = (SUMMARY.acuracia_resumo || []).filter((r) => !r.fcnn_colapsou && !r.lstm_colapsou).map((r) => r.ticker);
        }
        syncCheckboxes();
        renderSimulator();
      });
    });
  }

  function simulatePortfolio(tickers, stratId, fee, capital) {
    if (!tickers.length) return null;
    const baseTicker = tickers[0];
    const dates = STOCKS[baseTicker].reexecucao.datas_trade;
    const len = dates.length;
    const deltaFee = fee - BASE_FEE;
    const scale = capital / 10000;
    const n = tickers.length;

    const totalCurve = new Array(len).fill(0);
    tickers.forEach((t) => {
      const rx = STOCKS[t].reexecucao;
      const c = rx.curvas[stratId];
      const nOps = rx.metricas[stratId]?.num_operacoes ?? 0;
      if (!c) return;
      for (let i = 0; i < len; i++) {
        const progress = len > 1 ? i / (len - 1) : 1;
        const feeFactor = deltaFee === 0 ? 1 : Math.pow(1 - deltaFee, nOps * progress);
        totalCurve[i] += (c[i] * feeFactor * scale) / n;
      }
    });
    return { dates, curve: totalCurve.map((v) => +v.toFixed(2)) };
  }

  function renderSimulator() {
    const tickers = state.simTickers;
    if (!tickers.length) {
      document.getElementById("kpi-sim").innerHTML = `<div class="kpi"><div class="kpi-label">Carteira vazia</div><div class="kpi-value">0</div><div class="kpi-sub">Selecione pelo menos 1 ativo</div></div>`;
      ["chart-sim-equity", "chart-sim-drawdown", "chart-sim-fee-impact"].forEach((id) => Plotly.purge(id));
      return;
    }

    const curves = {};
    STRAT_ORDER.forEach((id) => { curves[id] = simulatePortfolio(tickers, id, state.simFee, state.simCapital); });

    document.getElementById("kpi-sim").innerHTML = STRAT_ORDER.map((id) => {
      const c = curves[id].curve;
      const endVal = c[c.length - 1];
      const ret = (endVal / state.simCapital - 1) * 100;
      const dd = Math.min(...calcDrawdownSeries(c));
      return `<div class="kpi">
        <div class="kpi-label">${STRAT_LABELS[id]}</div>
        <div class="kpi-value ${ret >= 0 ? "pos" : "neg"}">${fmtIntRs(endVal)}</div>
        <div class="kpi-sub">${fmtPct(ret)} • Max DD ${fmtPct(dd)}</div>
      </div>`;
    }).join("");

    Plotly.newPlot(
      "chart-sim-equity",
      STRAT_ORDER.map((id) => ({
        type: "scatter",
        mode: "lines",
        name: STRAT_LABELS[id],
        x: curves[id].dates,
        y: curves[id].curve,
        line: { color: STRAT_COLORS[id], width: id === "BuyHold" ? 1.8 : 2.3, dash: id === "BuyHold" ? "dot" : "solid" },
      })),
      baseLayout({ hovermode: "x unified", yaxis: { title: "Patrimônio (R$)", gridcolor: cssVar("--border") }, margin: { t: 40, r: 18, b: 44, l: 74 } }),
      PLOT_CFG
    );

    Plotly.newPlot(
      "chart-sim-drawdown",
      STRAT_ORDER.map((id) => ({
        type: "scatter",
        mode: "lines",
        name: STRAT_LABELS[id],
        x: curves[id].dates,
        y: calcDrawdownSeries(curves[id].curve),
        line: { color: STRAT_COLORS[id], width: 1.8 },
      })),
      baseLayout({ hovermode: "x unified", yaxis: { title: "Drawdown (%)", ticksuffix: "%", gridcolor: cssVar("--border") }, margin: { t: 40, r: 16, b: 44, l: 58 } }),
      PLOT_CFG
    );

    const xFees = FEE_GRID.map((f) => `${(f * 100).toFixed(2).replace(".", ",")}%`);
    Plotly.newPlot(
      "chart-sim-fee-impact",
      STRAT_ORDER.map((id) => ({
        type: "scatter",
        mode: "lines+markers",
        name: STRAT_LABELS[id],
        x: xFees,
        y: FEE_GRID.map((f) => {
          const sim = simulatePortfolio(tickers, id, f, state.simCapital);
          return +((sim.curve[sim.curve.length - 1] / state.simCapital - 1) * 100).toFixed(2);
        }),
        line: { color: STRAT_COLORS[id], width: 2.2 },
        marker: { size: 6.5 },
      })),
      baseLayout({ xaxis: { title: "Taxa por operação" }, yaxis: { title: "Retorno final (%)", gridcolor: cssVar("--border"), zeroline: true }, margin: { t: 40, r: 16, b: 48, l: 56 } }),
      PLOT_CFG
    );
  }

  // -------------------------------------------------------------------------
  // TAB 6: CLUSTERS & ABLATION (Pacote B.4)
  // -------------------------------------------------------------------------
  function renderClusters() {
    const rows = SUMMARY.tabela_artigo;
    const sumU = rows.reduce((a, r) => a + r.clusters.U, 0);
    const sumC = rows.reduce((a, r) => a + r.clusters.C, 0);
    const sumD = rows.reduce((a, r) => a + r.clusters.D, 0);
    const total = sumU + sumC + sumD;

    document.getElementById("kpi-clusters").innerHTML = [
      { label: "Total de Janelas (Tabela 3)", value: total.toLocaleString("pt-BR"), sub: "2.720 janelas por ativo" },
      { label: "Constant (C)", value: `${((sumC / total) * 100).toFixed(1)}%`, sub: `${sumC.toLocaleString("pt-BR")} janelas` },
      { label: "Upward (U)", value: `${((sumU / total) * 100).toFixed(1)}%`, cls: "pos", sub: `${sumU.toLocaleString("pt-BR")} janelas` },
      { label: "Downward (D)", value: `${((sumD / total) * 100).toFixed(1)}%`, cls: "neg", sub: `${sumD.toLocaleString("pt-BR")} janelas` },
    ].map((k) => `<div class="kpi"><div class="kpi-label">${k.label}</div><div class="kpi-value ${k.cls || ""}">${k.value}</div><div class="kpi-sub">${k.sub}</div></div>`).join("");

    const labels = rows.map((r) => r.sigla);
    Plotly.newPlot(
      "chart-clusters",
      [
        { type: "bar", name: "Upward (U)", x: labels, y: rows.map((r) => (r.clusters.U / r.clusters.total) * 100), marker: { color: "#0d9488" } },
        { type: "bar", name: "Constant (C)", x: labels, y: rows.map((r) => (r.clusters.C / r.clusters.total) * 100), marker: { color: "#94a3b8" } },
        { type: "bar", name: "Downward (D)", x: labels, y: rows.map((r) => (r.clusters.D / r.clusters.total) * 100), marker: { color: "#dc2626" } },
      ],
      baseLayout({ barmode: "stack", yaxis: { title: "Proporção (%)", range: [0, 100], gridcolor: cssVar("--border") }, margin: { t: 40, r: 16, b: 56, l: 56 } }),
      PLOT_CFG
    );

    const fmtN = (n) => (n != null ? Number(n).toLocaleString("pt-BR") : "—");
    document.querySelector("#table-ablation tbody").innerHTML = (SUMMARY.ablacao_h5 || [])
      .map(
        (ab) => `<tr>
          <td class="left"><strong>${ab.experimento}</strong></td>
          <td class="left"><span class="code-inline">${ab.prefixo_fcnn}*</span> / <span class="code-inline">${ab.prefixo_lstm}*</span></td>
          <td>${ab.arquivos_fcnn}</td>
          <td>${fmtN(ab.params_fcnn)}</td>
          <td>${ab.arquivos_lstm}</td>
          <td>${fmtN(ab.params_lstm)}</td>
          <td class="left" style="white-space:normal;color:var(--text-muted);">${ab.observacao}</td>
        </tr>`
      )
      .join("");

    document.querySelector("#table-clusters tbody").innerHTML = rows
      .map((r) => {
        const c = r.clusters;
        return `<tr>
          <td class="left"><strong>${r.ticker}</strong></td>
          <td class="left" style="color:var(--text-muted)">${r.setor}</td>
          <td class="pos">${c.U}</td>
          <td>${c.C}</td>
          <td class="neg">${c.D}</td>
          <td>${c.total}</td>
          <td>${((c.U / c.total) * 100).toFixed(1)}%</td>
          <td>${((c.D / c.total) * 100).toFixed(1)}%</td>
        </tr>`;
      })
      .join("");
  }

  // -------------------------------------------------------------------------
  // TAB 7: ABOUT & CITATION
  // -------------------------------------------------------------------------
  function initCitationControls() {
    document.querySelectorAll("button[data-cite]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("button[data-cite]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.citeFormat = btn.dataset.cite;
        renderCitationBox();
      });
    });

    const copyBtn = document.getElementById("btn-copy-cite");
    copyBtn.addEventListener("click", async () => {
      const txt = document.getElementById("cite-text").textContent;
      try {
        await navigator.clipboard.writeText(txt);
      } catch {
        const ta = document.createElement("textarea");
        ta.value = txt;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      copyBtn.textContent = "Copiado!";
      setTimeout(() => { copyBtn.textContent = "Copiar citação"; }, 1800);
    });
  }

  function renderCitationBox() {
    const cites = MANIFEST.artigo?.citacoes || {};
    document.getElementById("cite-text").textContent = cites[state.citeFormat] || "";
  }

  function renderAbout() {
    renderCitationBox();
    document.querySelector("#table-hyper tbody").innerHTML = MANIFEST.hiperparametros_comparacao
      .map(
        (h) => `<tr>
          <td class="left"><strong>${h.modelo}</strong></td>
          <td class="left">${h.item}</td>
          <td class="left" style="color:var(--text-muted)">${h.artigo}</td>
          <td class="left"><span class="code-inline">${h.codigo_h5}</span></td>
        </tr>`
      )
      .join("");

    document.getElementById("availability-summary").innerHTML = [
      { label: "Total no Artigo", value: MANIFEST.total_ativos, sub: "19 ações + ETF BOVA11" },
      { label: "CSV Direto + Alias", value: MANIFEST.ativos_csv_disponiveis, cls: "pos", sub: `Aliases: ${MANIFEST.ativos_alias.join(", ") || "nenhum"}` },
      { label: "Deslistados / Sem Histórico", value: MANIFEST.ativos_indisponiveis.length, cls: "neg", sub: MANIFEST.ativos_indisponiveis.join(", ") || "nenhum" },
    ].map((k) => `<div class="kpi"><div class="kpi-label">${k.label}</div><div class="kpi-value ${k.cls || ""}">${k.value}</div><div class="kpi-sub">${k.sub}</div></div>`).join("");
  }

  // Bootstrap
  loadUrlState();
  initShell();
  initCommandPalette();
  initOverviewControls();
  initStockControls();
  initAccuracyControls();
  initCompareControls();
  initSimulatorControls();
  initCitationControls();
  document.getElementById("select-stock").value = state.selectedTicker;
  switchTab(state.activeTab);
})();
