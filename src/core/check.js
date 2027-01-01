import { spawn } from 'node:child_process'
import { createWriteStream } from 'node:fs'
import { setPriority } from 'node:os'

export const TIMED_OUT = 124
const NOT_STARTED = 127
const PRIORITY = 10

export async function runCheck({ dir, command, file, seconds, warn = () => {} }) {
  const output = createWriteStream(file)
  output.on('error', (error) => warn(`check output not written: ${error.message}`))
  const exitCode = await new Promise((resolve) => {
    const child = spawn('sh', ['-c', command], { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
    const pipes = [child.stdout, child.stderr]
    let over = false
    const end = (code) => {
      if (over) return
      over = true
      clearTimeout(timer)
      for (const pipe of pipes) {
        pipe.unpipe(output)
        pipe.destroy()
      }
      resolve(code)
    }
    const timer = setTimeout(() => {
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch {
        child.kill('SIGKILL')
      }
      end(TIMED_OUT)
    }, seconds * 1000)
    try {
      setPriority(child.pid, PRIORITY)
    } catch (error) {
      warn(`check priority not lowered: ${error.message}`)
    }
    for (const pipe of pipes) pipe.pipe(output, { end: false })
    child.once('error', (error) => {
      output.write(String(error))
      end(NOT_STARTED)
    })
    child.once('close', (code, signal) => end(code ?? (signal === null ? 1 : TIMED_OUT)))
  })
  await new Promise((resolve) => output.end(resolve))
  return exitCode
}
