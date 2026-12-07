import fs from 'node:fs/promises'
import path from 'node:path'

const ROOT = new URL('../miniprogram/', import.meta.url)
const VOID_TAGS = new Set([
  'input',
  'image',
  'textarea',
  'progress',
  'slider',
  'switch',
  'checkbox',
  'radio',
  'icon'
])

async function readJson(file) {
  const text = await fs.readFile(file, 'utf8')
  return JSON.parse(text)
}

async function exists(file) {
  try {
    await fs.access(file)
    return true
  } catch {
    return false
  }
}

function stripComments(text) {
  return text.replace(/<!--[\s\S]*?-->/g, '')
}

function checkWxmlBalance(file, text) {
  const stack = []
  const tagPattern = /<\/?([a-zA-Z][\w-]*)(?:\s[^<>]*)?>/g
  let match

  while ((match = tagPattern.exec(stripComments(text)))) {
    const raw = match[0]
    const tag = match[1]
    const closing = raw.startsWith('</')
    const selfClosing = raw.endsWith('/>') || VOID_TAGS.has(tag)

    if (closing) {
      const last = stack.pop()
      if (last !== tag) {
        throw new Error(`${file}: closing </${tag}> does not match <${last || 'none'}>`)
      }
    } else if (!selfClosing) {
      stack.push(tag)
    }
  }

  if (stack.length > 0) {
    throw new Error(`${file}: unclosed <${stack[stack.length - 1]}>`)
  }
}

function findRiskyExpressions(file, text) {
  const risky = []
  const pattern = /\{\{([^}]*)\}\}/g
  let match
  while ((match = pattern.exec(text))) {
    const expr = match[1]
    if (/\|\|/.test(expr)) {
      risky.push(`${file}: avoid || in template expression "{{${expr}}}"`)
    }
  }
  return risky
}

async function main() {
  const appJsonPath = new URL('app.json', ROOT)
  const appJson = await readJson(appJsonPath)
  const errors = []
  const warnings = []

  for (const page of appJson.pages || []) {
    for (const ext of ['js', 'json', 'wxml', 'wxss']) {
      const file = new URL(`${page}.${ext}`, ROOT)
      if (!(await exists(file))) {
        errors.push(`${page}: missing .${ext}`)
      }
    }
  }

  const jsonFiles = await collectFiles(ROOT, file => file.endsWith('.json'))
  for (const file of jsonFiles) {
    try {
      await readJson(file)
    } catch (error) {
      errors.push(`${file}: ${error.message}`)
    }
  }

  const wxmlFiles = await collectFiles(ROOT, file => file.endsWith('.wxml'))
  for (const file of wxmlFiles) {
    const text = await fs.readFile(file, 'utf8')
    try {
      checkWxmlBalance(file, text)
    } catch (error) {
      errors.push(error.message)
    }
    warnings.push(...findRiskyExpressions(file, text))
  }

  for (const warning of warnings) {
    console.warn(`WARN ${warning}`)
  }

  if (errors.length > 0) {
    for (const error of errors) {
      console.error(`ERROR ${error}`)
    }
    process.exitCode = 1
    return
  }

  console.log(`Checked ${appJson.pages.length} pages, ${jsonFiles.length} JSON files, ${wxmlFiles.length} WXML files`)
}

async function collectFiles(rootUrl, predicate) {
  const rootPath = rootUrl.pathname
  const result = []

  async function walk(dir) {
    const entries = await fs.readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(full)
      } else if (predicate(full)) {
        result.push(full)
      }
    }
  }

  await walk(rootPath)
  return result
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
