const get = id => document.getElementById(id);
const format = new Intl.NumberFormat('ko-KR', {
  minimumFractionDigits: 1, maximumFractionDigits: 1,
});
const axisNumber = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 8 });
const exact = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
const weekSelect = get('weekSelect');
const dateLabel = date => date.replaceAll('-', '. ') + '.';
const trendDateLabel = date => {
  const weekday = '일월화수목금토'[new Date(date).getUTCDay()];
  return date.slice(5).replace('-', '/') + '(' + weekday + ')';
};
let displayedWeek = '';
let balanceChart;
let report;
let trendCategory = 'total';
let movementCategory = 'total';
const categoryLabels = {"total":"합계","krw":"수시원화","deposit":"정기예적금","fx":"수시외화"};

function renderBalance(id, balance, note) {
  const card = get(id);
  const amount = card.querySelector('[data-amount]');
  const unit = card.querySelector('.unit');
  amount.textContent = balance ? format.format(balance.amount / 100000000) : '—';
  unit.hidden = !balance;
  card.querySelector('[data-note]').textContent = note;
  if (balance) amount.parentElement.title = exact.format(balance.amount) + '원';
  else amount.parentElement.removeAttribute('title');
}

function renderTrend(trend = [], category = 'total') {
  const label = category === 'total' ? '합산 잔액' : categoryLabels[category] + ' 잔액';
  const canvas = get('balanceChart');
  const status = get('trendStatus');
  balanceChart?.destroy();
  balanceChart = undefined;
  canvas.hidden = true;
  status.hidden = false;
  if (!trend.some(point => point.amount !== null)) {
    status.textContent = '일자별 ' + label + '이 없습니다.';
    return;
  }
  const { Chart, ChartDataLabels } = window;
  if (!Chart || !ChartDataLabels) {
    status.textContent = '그래프를 불러오지 못했습니다.';
    return;
  }

  const balancesByDate = new Map();
  for (const key of ['krw', 'deposit', 'fx']) {
    for (const { date, closing } of report?.movementsByCategory?.[key] ?? []) {
      if (!balancesByDate.has(date)) balancesByDate.set(date, {});
      balancesByDate.get(date)[key] = closing;
    }
  }
  const totalsByDate = new Map((report?.trend ?? []).map(({ date, amount }) => [date, amount]));
  const accountsByDate = new Map((report?.movementsByCategory?.[category] ?? [])
    .map(({ date, accounts }) => [date, accounts ?? []]));
  const tooltipAmount = amount => Number.isFinite(amount) ? format.format(amount / 100000000) + '억원' : '미집계';
  const labels = trend.map(({ date }) => trendDateLabel(date));
  const amounts = trend.map(({ amount }) => amount === null ? null : Math.round(amount / 1e7) / 10);
  canvas.setAttribute('aria-label', '일자별 ' + label + ' (억원). ' + labels.map((date, index) =>
    date + ' ' + (amounts[index] === null ? '집계 없음' : format.format(amounts[index])),
  ).join(', '));
  canvas.hidden = false;
  status.hidden = true;
  balanceChart = new Chart(canvas, {
    type: 'line',
    plugins: [ChartDataLabels],
    data: {
      labels,
      datasets: [{
        label,
        data: amounts,
        borderColor: '#A83D56',
        borderWidth: 2,
        tension: 0.25,
        fill: false,
        pointBackgroundColor: '#A83D56',
        pointBorderColor: '#A83D56',
        pointBorderWidth: 0,
        pointRadius: 4,
        pointHoverRadius: 6,
        pointHitRadius: 10,
        datalabels: {
          display: ctx => amounts[ctx.dataIndex] !== null,
          color: '#A83D56',
          font: { size: 11, weight: 'bold' },
          anchor: 'end',
          align: 'top',
          formatter: value => format.format(value),
        },
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          display: false,
          position: 'top',
          align: 'end',
          labels: { usePointStyle: true, pointStyle: 'circle', boxWidth: 8, boxHeight: 8, color: '#4B5768', font: { size: 12 } },
        },
        tooltip: {
          backgroundColor: '#321D28',
          cornerRadius: 8,
          padding: 10,
          titleFont: { size: 12 },
          bodyFont: { size: 12.5 },
          displayColors: false,
          bodySpacing: 5,
          callbacks: {
            label: ({ dataIndex }) => {
              const { date } = trend[dataIndex];
              if (category !== 'total') {
                const accounts = (accountsByDate.get(date) ?? [])
                  .filter(({ amount }) => Number.isFinite(amount) && amount !== 0);
                if (!accounts.length) return ['잔액 있는 계좌 없음'];
                return accounts.map(({ bank, suffix, currency, amount }, index) => {
                  const accountLabel = (bank || '계좌 ' + (index + 1)) +
                    (suffix ? ' (' + suffix + ')' : bank ? ' (계좌 ' + (index + 1) + ')' : '') +
                    (currency && currency !== 'KRW' ? ' ' + currency : '');
                  return accountLabel + ': ' + tooltipAmount(amount);
                });
              }
              const balances = balancesByDate.get(date);
              return ['krw', 'deposit', 'fx'].map(key =>
                categoryLabels[key] + (key === 'fx' ? ' (원화 환산)' : '') + ': ' + tooltipAmount(balances?.[key]),
              );
            },
            footer: items => items.length
              ? '합계: ' + tooltipAmount(category === 'total'
                ? totalsByDate.get(trend[items[0].dataIndex].date)
                : trend[items[0].dataIndex].amount)
              : '',
          },
        },
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: '#7C8898', font: { size: 11.5 } } },
        y: {
          grace: '12%',
          grid: { color: '#EEF1F5' },
          ticks: {
            color: '#7C8898',
            font: { size: 11.5 },
            ...(category === 'deposit' ? { maxTicksLimit: 7 } : {}),
            callback: value => axisNumber.format(value) + '억',
          },
        },
      },
    },
  });
}

function renderMovements(movements) {
  const number = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 0 });
  const amount = value => Number.isFinite(value) ? number.format(value) : '—';
  const rows = movements.map(({ date, increase, decrease, net, closing }) => {
    const row = document.createElement('tr');
    const formattedNet = (net > 0 ? '+' : '') + amount(net);
    const values = [dateLabel(date), amount(increase), amount(decrease), formattedNet, amount(closing)];
    const classes = ['', 'movement-up', 'movement-down', net > 0 ? 'movement-up' : net < 0 ? 'movement-down' : '', ''];
    values.forEach((value, index) => {
      const cell = document.createElement('td');
      cell.textContent = value;
      cell.className = classes[index];
      row.append(cell);
    });
    return row;
  });
  get('movementRows').replaceChildren(...rows);
}

async function loadBalances(requestedWeek) {
  weekSelect.disabled = true;
  get('kpis').setAttribute('aria-busy', 'true');
  get('status').textContent = '';
  try {
    const query = requestedWeek ? '?' + new URLSearchParams({ week: requestedWeek }) : '';
    const response = await fetch('/api/balances' + query, {
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { Accept: 'application/json', 'X-Requested-With': 'AROPET-Dashboard' },
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || '잔액 조회에 실패했습니다.');
    const preview = data.mode === 'preview';
    weekSelect.replaceChildren(...data.weeks.map(week => new Option(week, week)));
    weekSelect.value = data.week;
    for (const [id, balance] of Object.entries(data.balances)) {
      const date = balance ? dateLabel(balance.date) + ' 기준' : '잔액 미등록';
      renderBalance(id, balance, balance && id === 'fx' ? date + ' · 원화 환산' : date);
    }
    const total = data.total;
    renderBalance('total', total, total
      ? (total.date ? dateLabel(total.date) + ' 기준' : '항목별 최신 잔액 합산')
      : '집계 대기');
    get('footer').textContent = preview
      ? '구글 스프레드시트에서 확인한 잔액으로 만든 미리보기 · 경영지원실'
      : '본 보고서는 구글 스프레드시트 데이터와 실시간 연동됩니다. · 경영지원실';
    report = data;
    updateMovements();
    displayedWeek = data.week;
    updateTrend();
  } catch (error) {
    get('status').textContent = displayedWeek
      ? '잔액 조회에 실패해 마지막으로 조회한 주차를 표시합니다.'
      : error.message;
    weekSelect.value = displayedWeek;
    if (!displayedWeek) {
      weekSelect.options[0].textContent = '주차 조회 실패';
      get('trendStatus').textContent = '잔액 추이를 조회하지 못했습니다.';
      for (const id of ['krw', 'deposit', 'fx', 'total']) renderBalance(id, null, '조회 대기');
    }
  } finally {
    weekSelect.disabled = !displayedWeek;
    get('kpis').setAttribute('aria-busy', 'false');
  }
}

function categoryMovements(category) {
  return category === 'total' ? report.movements ?? [] : report.movementsByCategory?.[category] ?? [];
}

function updateTrend() {
  if (!report) return;
  const trend = trendCategory === 'total' ? report.trend : categoryMovements(trendCategory)
    .map(({ date, closing }) => ({ date, amount: closing }));
  try {
    renderTrend(trend, trendCategory);
  } catch {
    get('balanceChart').hidden = true;
    get('trendStatus').hidden = false;
    get('trendStatus').textContent = '그래프를 표시하지 못했습니다.';
  }
}

function updateMovements() {
  if (report) renderMovements(categoryMovements(movementCategory));
}

function bindCategoryButtons(id, selectCategory) {
  const buttons = [...get(id).querySelectorAll('button[data-category]')];
  for (const button of buttons) {
    button.addEventListener('click', () => {
      for (const option of buttons) option.setAttribute('aria-pressed', String(option === button));
      selectCategory(button.dataset.category);
    });
  }
}

bindCategoryButtons('trendCategories', category => {
  trendCategory = category;
  updateTrend();
});
bindCategoryButtons('movementCategories', category => {
  movementCategory = category;
  updateMovements();
});
window.lucide?.createIcons();
weekSelect.addEventListener('change', () => loadBalances(weekSelect.value));
loadBalances();
