import { expect, test } from "@playwright/test";
import { pad, suggestRedactions, type OcrLine } from "../src/features/vault/redactionSuggestions";

// Builds an OCR line from fictional text: each word is 10 px per character wide, 20 px tall.
function line(text: string, row = 0): OcrLine {
  let left = 0;
  return {
    words: text.split(" ").map((word) => {
      const box = { left, top: row * 30, right: left + word.length * 10, bottom: row * 30 + 20 };
      left = box.right + 10;
      return { text: word, box, confidence: 90 };
    }),
  };
}

function kinds(lines: OcrLine[], names: string[] = []) {
  return suggestRedactions(lines, names).map(({ kind, text, strength }) => `${kind}:${text}:${strength}`);
}

test("finds Sri Lankan phone numbers across spaced words and ignores dates", () => {
  expect(kinds([line("Call me on 077 123 4567 tonight")])).toEqual(["phone:077 123 4567:likely"]);
  expect(kinds([line("WhatsApp +94 71 234 5678")])).toEqual(["phone:+94 71 234 5678:likely"]);
  expect(kinds([line("Ref 4471 2290 183")])).toEqual(["phone:4471 2290 183:possible"]);
  expect(kinds([line("Card 4471 2290 1833 5521")])).toEqual([]);
  expect(kinds([line("Sent 2026-12-19 10 30")])).toEqual([]);
  expect(kinds([line("Code 1234 only")])).toEqual([]);
});

test("finds email addresses, handles and profile links without double counting", () => {
  expect(kinds([line("write to fictional.person@example.org now")])).toEqual(["email:fictional.person@example.org:likely"]);
  expect(kinds([line("follow @fictional_handle and @x.demo")])).toEqual([
    "handle:@fictional_handle:likely", "handle:@x.demo:likely",
  ]);
  expect(kinds([line("see instagram.com/fictional.profile today")])).toEqual(["link:instagram.com/fictional.profile:likely"]);
  // OCR may read the underscore in "@fictional_handle" as a space: cover the next close word too, but only one.
  expect(kinds([line("from @fictional handle today")])).toEqual(["handle:@fictional handle:likely"]);
  expect(kinds([line("ask @fictional and wait")])).toEqual(["handle:@fictional:likely"]);
});

test("finds names the user typed, names after labels and capitalised runs", () => {
  expect(kinds([line("I saw nimali at the station")], ["Nimali Perera"])).toEqual(["name:nimali:likely"]);
  expect(kinds([line("Name: Kasun Fernando")])).toEqual(["name:Kasun Fernando:possible"]);
  expect(kinds([line("Message from Tharushi Silva yesterday")])).toEqual(["name:Tharushi Silva:possible"]);
  expect(kinds([line("The Monday Delete Photo")])).toEqual([]);
  expect(kinds([line("පෙබරවාරි නම: නිමාලි")])).toEqual(["name:නිමාලි:possible"]);
  expect(kinds([line("பெயர்: கவிதா")])).toEqual(["name:கவிதா:possible"]);
});

test("boxes cover every word of a match and grow without leaving the image", () => {
  const [phone] = suggestRedactions([line("Call 077 123 4567")]);
  expect(phone.box).toEqual({ left: 50, top: 0, right: 170, bottom: 20 });
  expect(pad(phone.box, 160, 22)).toEqual({ left: 46, top: 0, right: 160, bottom: 22 });
  expect(suggestRedactions([line("first line", 0), line("Call 0771234567", 1)])[0].box.top).toBe(30);
});
