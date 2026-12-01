document.querySelectorAll('button[aria-controls]').forEach((button) => {
  button.addEventListener('click', () => {
    const panel = document.getElementById(button.getAttribute('aria-controls'));
    const expanded = button.getAttribute('aria-expanded') === 'true';
    button.setAttribute('aria-expanded', String(!expanded));
    panel.hidden = expanded;
    button.replaceChildren(document.createTextNode(expanded ? '근거 자세히 보기 ' : '근거 접기 '));
    const symbol = document.createElement('span');
    symbol.setAttribute('aria-hidden', 'true');
    symbol.textContent = expanded ? '＋' : '−';
    button.append(symbol);
  });
});
