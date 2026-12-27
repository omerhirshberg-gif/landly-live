import { Fragment, type ReactNode } from 'react'

/** A translated template with its {placeholders} filled by left-to-right isolated values, so a number, date, price or host never reorders the Hebrew around it. */
export default function Rich({ text, vars }: { text: string; vars: Record<string, ReactNode> }) {
  return (
    <>
      {text.split(/(\{\w+\})/g).map((part, i) => {
        const key = /^\{(\w+)\}$/.exec(part)?.[1]
        return <Fragment key={i}>{key !== undefined && key in vars ? <bdi dir="ltr" className="tabular-nums">{vars[key]}</bdi> : part}</Fragment>
      })}
    </>
  )
}
