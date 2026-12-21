const display = document.querySelector("output");
let value = "0", left = 0, operator = "", fresh = true;
function press(key) {
  if (key === "AC" || value === "Error") {
    value = "0"; operator = ""; fresh = true;
  } else if (/^[0-9.]$/.test(key)) {
    if (fresh) value = "0";
    fresh = false;
    if (key === "." && value.includes(".")) return;
    if (value.length < 14) value = value === "0" && key !== "." ? key : value + key;
  } else if (key === "±") value = String(-Number(value));
  else if (key === "%") value = String(Number(value) / 100);
  else {
    if (operator && !fresh) {
      const right = Number(value);
      const result = {"+":left+right,"−":left-right,"×":left*right,"÷":left/right}[operator];
      value = Number.isFinite(result) ? String(Number(result.toPrecision(12))) : "Error";
    }
    left = Number(value);
    operator = key === "=" ? "" : key;
    fresh = true;
  }
  display.textContent = value;
}
for (const key of "AC ± % ÷ 7 8 9 × 4 5 6 − 1 2 3 + 0 . =".split(" ")) {
  const button = document.createElement("button");
  button.textContent = key;
  button.onclick = () => press(key);
  document.querySelector("div").append(button);
}
