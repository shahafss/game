// Size budgets of the item art build (feature 025, contracts/build-script.md step 4). Pure: the
// build measures the encoded files and passes the sizes in.

export interface BudgetInput {
  // "lobby" or "run": the output's name in the report
  name: string
  // Size of each WebP file of the output
  webpBytes: readonly number[]
  // Gzipped size of each JSON file of the output
  jsonGzipBytes: readonly number[]
  budgetBytes: number
}

export interface BudgetLine {
  name: string
  bytes: number
  budgetBytes: number
  over: boolean
}

export interface BudgetReport {
  lines: BudgetLine[]
  // True when any output is over its budget
  over: boolean
}

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0)

export function budgetReport(outputs: readonly BudgetInput[]): BudgetReport {
  const lines = outputs.map((output): BudgetLine => {
    const bytes = sum(output.webpBytes) + sum(output.jsonGzipBytes)
    return {
      name: output.name,
      bytes,
      budgetBytes: output.budgetBytes,
      over: bytes > output.budgetBytes,
    }
  })
  return { lines, over: lines.some((line) => line.over) }
}

// "lobby: 301234 / 614400 bytes (49 %)" or "run: 160000 / 153600 bytes OVER BUDGET"
export function formatBudgetLine(line: BudgetLine): string {
  const used = `${line.name}: ${line.bytes} / ${line.budgetBytes} bytes`
  return line.over
    ? `${used} OVER BUDGET`
    : `${used} (${Math.round((line.bytes / line.budgetBytes) * 100)} %)`
}
