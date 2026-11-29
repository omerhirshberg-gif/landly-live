import { splitNumbers } from '@/lib/inventory/raayonitRedemption'

// A line of instructions with each phone number and percentage in its own left-to-right isolate that never wraps, so "03-9223392" and "50%" read in order
// and stay on one line inside Hebrew text. Native: isolateNumbersNoBreak in lib/inventory/raayonitRedemption.ts.
export default function IsolatedNumbers({ text }: { text: string }) {
  return (
    <>
      {splitNumbers(text).map((part, i) => (part.number ? <bdi key={i} dir="ltr" className="whitespace-nowrap">{part.text}</bdi> : part.text))}
    </>
  )
}
