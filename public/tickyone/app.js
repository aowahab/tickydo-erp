'use strict';

const key = 'tickyone.demo.v1';
const data = JSON.parse(sessionStorage.getItem(key)) || {
  people: [
    {name:'Mira Khan', role:'Payroll officer', question:'How would you verify an overtime claim?', answer:'Compare approved shifts with attendance and the payroll register.'},
    {name:'Arif Das', role:'Sales executive', question:'How would you follow up with a new retailer?'}
  ],
  payments: [{id:'EMP-01', month:'2026-01', amount:35000, hours:48}]
};
const panel = document.querySelector('#panel');
let page = 'hire';

function element(tag, ...children) {
  const node = document.createElement(tag);
  node.append(...children);
  return node;
}

function flags(payment, rows) {
  const reasons = [];
  if (payment.hours > 40) reasons.push('Over 40 hours');
  if (rows.some(other => other !== payment && other.id === payment.id &&
      other.month === payment.month && other.amount === payment.amount)) reasons.push('Possible duplicate');
  return reasons;
}

function form(fields, submit, save) {
  const node = element('form');
  for (const [name, label, type = 'text', max] of fields) {
    const input = element(type === 'textarea' ? 'textarea' : 'input');
    if (type !== 'textarea') input.type = type;
    input.name = name;
    input.required = true;
    input.maxLength = 2000;
    if (type === 'number') {
      input.min = name === 'amount' ? 1 : 0;
      input.max = max;
    }
    input.oninput = () => input.setCustomValidity('');
    node.append(element('label', label, input));
  }
  node.append(element('button', submit));
  node.onsubmit = event => {
    event.preventDefault();
    const values = {};
    for (const input of node.elements) {
      if (!input.name) continue;
      if (!input.value.trim()) {
        input.setCustomValidity('Enter a value');
        return input.reportValidity();
      }
      values[input.name] = input.type === 'number' ? input.valueAsNumber : input.value.trim();
    }
    save(values);
    sessionStorage.setItem(key, JSON.stringify(data));
    render();
  };
  return node;
}

function row(...items) {
  const node = element('div', ...items);
  node.className = 'row';
  panel.append(node);
}

function render() {
  const {people, payments} = data;
  const metrics = [
    ['Candidates', people.length],
    ['Awaiting review', people.filter(p => p.answer && p.score == null).length],
    ['Reviewed', people.filter(p => p.score != null).length],
    ['Flagged payments', payments.filter(p => flags(p, payments).length).length]
  ];
  document.querySelector('#stats').replaceChildren(...metrics.map(([label, count]) =>
    element('div', label, element('b', count))));
  for (const button of document.querySelectorAll('nav button')) {
    button.setAttribute('aria-pressed', button.dataset.page === page);
  }
  panel.replaceChildren();
  if (page === 'audit') {
    panel.append(element('h2','Payroll checks'),
      element('p','Check monthly overtime above 40 hours and repeated amounts for the same employee and month. Review flags manually.'),
      form([['id','Employee ID'],['month','Pay month','month'],['amount','Whole BDT','number',999999999],
        ['hours','Overtime hours','number',744]], 'Check payment', p => {
          p.id = p.id.toUpperCase();
          payments.unshift(p);
        }));
    for (const p of payments) {
      row(element('div', p.id + ' · ' + p.month, element('p','৳' + p.amount.toLocaleString('en-IN') + ' · ' + p.hours + ' h OT')),
        element('em', flags(p,payments).join(' · ') || 'No flags'));
    }
    return;
  }
  if (page === 'hire') {
    panel.append(element('h2','Candidate pipeline'),
      form([['name','Candidate'],['role','Position'],['question','Written question']], 'Add candidate', p => people.unshift(p)));
  } else {
    panel.append(element('h2','Written assessments'),element('p','Record responses and enter a human reviewer’s score.'));
  }
  for (const p of people) {
    const info = element('div', element('strong',p.name), element('p',p.role));
    const status = p.score != null ? p.score + '/100' : p.answer ? 'Awaiting review' : 'Awaiting answer';
    row(info, element('em',status));
    if (page === 'exam') {
      info.append(element('div',p.question));
      if (p.answer) info.append(element('p',p.answer));
      if (p.score == null) panel.append(p.answer
        ? form([['score','Score (0–100)','number',100]],'Save review', v => Object.assign(p,v))
        : form([['answer','Written answer','textarea']],'Submit answer', v => Object.assign(p,v)));
    }
  }
}

document.querySelector('nav').onclick = event => {
  if (!event.target.dataset.page) return;
  page = event.target.dataset.page;
  render();
};
render();
