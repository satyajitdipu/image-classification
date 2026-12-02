import fs from 'node:fs';
import path from 'node:path';

/** Small JSON-file store. Writes are atomic (temp file + rename) and debounced. */
export class JsonStore {
  constructor(file, defaults, delay = 200) {
    this.file = file;
    this.delay = delay;
    this.timer = null;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this.data = fs.existsSync(file)
      ? { ...defaults, ...JSON.parse(fs.readFileSync(file, 'utf8')) }
      : structuredClone(defaults);
  }

  save() {
    this.timer ??= setTimeout(() => this.flush(), this.delay);
  }

  flush() {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = null;
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data));
    fs.renameSync(tmp, this.file);
  }
}
