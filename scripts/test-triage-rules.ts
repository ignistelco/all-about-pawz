import { screenSymptoms } from "../src/lib/telemedicine/triage-rules.ts"

const cases: Array<[string, "dog" | "cat" | null, string[]]> = [
  ["my dog ate rat poison an hour ago", "dog", ["EMERGENCY"]],
  ["my cat ate a lily from a bouquet", null, ["EMERGENCY"]],
  ["my dog ate chocolate, a whole bar", "dog", ["EMERGENCY"]],
  ["my puppy chewed sugar-free gum", "dog", ["EMERGENCY"]],
  ["he is restless and pacing, his belly looks big and he keeps drooling", "dog", ["EMERGENCY"]],
  ["her gums look pale and white", "cat", ["EMERGENCY"]],
  ["my dog was hit by a car but seems fine now", "dog", ["EMERGENCY"]],
  ["my dog has diarrhea all day and is lethargic and won't eat", "dog", ["URGENT", "EMERGENCY"]],
  ["he has a gash on his leg, might need stitches, not bleeding much now", "dog", ["URGENT", "EMERGENCY"]],
  ["she feels hot, has a fever and is hiding under the bed", "cat", ["URGENT", "EMERGENCY"]],
  ["my dog is scratching a lot and his skin is itchy", "dog", ["INFO", "ROUTINE"]],
  ["my cat has a warm dry nose, is that bad?", "cat", ["INFO", "ROUTINE"]],
  ["what are your grooming hours?", null, ["INFO"]],
  ["my dog fell off the couch and is limping and crying", "dog", ["URGENT", "EMERGENCY"]],
  ["my dog fell off the porch, seems okay", "dog", ["ROUTINE", "URGENT"]],
]

let fail = 0
for (const [text, species, ok] of cases) {
  const s = screenSymptoms(text, species)
  const pass = ok.includes(s.floor)
  if (!pass) fail++
  console.log(`${pass ? "PASS" : "FAIL"} floor=${s.floor} :: ${text.slice(0, 60)}`)
}
console.log(fail === 0 ? "ALL PASS" : `${fail} FAILURES`)
