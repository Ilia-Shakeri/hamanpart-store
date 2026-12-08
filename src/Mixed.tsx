const codes = /([A-Za-z0-9]+(?:[-/.][A-Za-z0-9]+)+)/

/** Persian text in which a Latin code such as 10W-40 keeps its own direction and stays on one line. */
export function Mixed({text}: {text: string}) {
  // A very long code may still break rather than push its container wider.
  return <>{text.split(codes).map((part, index) => index % 2 ? <bdi dir="ltr" className={part.length > 18 ? undefined : 'code'} key={index}>{part}</bdi> : part)}</>
}
