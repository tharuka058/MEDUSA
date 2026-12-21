/**
 * Sri Lankan emergency and support numbers from the NEXT HER 2026 delegate booklet ("Verified Sri Lankan
 * Emergency Directory"). They are part of the app itself, so they show offline even before the library is saved.
 */
const contacts: { name: string; numbers: string[] }[] = [
  { name: "Police emergency service", numbers: ["119"] },
  { name: "Police Children and Women Bureau", numbers: ["109", "011 244 4444"] },
  { name: "Sri Lanka CERT (online harassment)", numbers: ["101", "011 269 1692"] },
  { name: "Women In Need (WIN) crisis line", numbers: ["011 267 2321", "077 723 6516"] },
  { name: "National Women's Helpline", numbers: ["1938"] },
  { name: "National Child Protection Authority (under 18)", numbers: ["1929"] },
  { name: "Suwa Seriya ambulance", numbers: ["1990"] },
];

export function EmergencyNumbers() {
  return <section className="emergency-numbers" aria-labelledby="emergency-numbers-title">
    <h3 id="emergency-numbers-title">Emergency numbers</h3>
    <p>Tap a number to call.</p>
    <ul>{contacts.map((item) => <li key={item.name}>
      <span>{item.name}</span>
      <span className="emergency-number-links">{item.numbers.map((number) =>
        <a key={number} href={`tel:${number.replace(/\s/g, "")}`}>{number}</a>)}</span>
    </li>)}</ul>
  </section>;
}
