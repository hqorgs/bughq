import { clearTimeout, setTimeout } from 'node:timers'

/** Limit how long a server render waits for data. STX client timers are inert during SSR. */
export async function withQueryTimeout<T>(query: Promise<T>, milliseconds = 5000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Query timed out')), milliseconds)
  })
  try {
    return await Promise.race([query, deadline])
  }
  finally {
    clearTimeout(timer)
  }
}
