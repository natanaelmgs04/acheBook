// Monta o aplicativo de Android (dist/acheBook-tablet.apk) com as ferramentas do SDK, sem Gradle.
// Uso: node scripts/montar-apk.mjs
// Precisa do Java (JDK) e do Android SDK (build-tools e platforms;android-36).
//   ANDROID_HOME   pasta do SDK (padrão: ~/Android/Sdk)
//   ACHEBOOK_CHAVE pasta da chave de assinatura (padrão: ~/Android/chave-acheBook). Guarde uma cópia dela:
//                  sem a mesma chave, o Android não aceita uma versão nova por cima da instalada.
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { tabletHtml } from '../server/tablet.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SDK = process.env.ANDROID_HOME || path.join(os.homedir(), 'Android', 'Sdk');
const KEYS = process.env.ACHEBOOK_CHAVE || path.join(os.homedir(), 'Android', 'chave-acheBook');
const last = (d) => path.join(d, fs.readdirSync(d).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1));
const TOOLS = last(path.join(SDK, 'build-tools'));
const JAR = path.join(SDK, 'platforms', 'android-36', 'android.jar');
const win = process.platform === 'win32';
// o "java" do PATH às vezes é só um atalho: pergunta a ele onde está o JDK de verdade (a resposta sai no stderr)
const javaHome = /java\.home = (.+)/.exec(spawnSync('java', ['-XshowSettings:properties', '-version'], { encoding: 'utf8' }).stderr || '')?.[1]?.trim() || process.env.JAVA_HOME;
const jdk = (n) => (javaHome ? path.join(javaHome, 'bin', n) : n);
const run = (cmd, args) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'inherit'] });
const sdkJar = (jar, main, args) => run(jdk('java'), ['-cp', path.join(TOOLS, 'lib', jar), main, ...args]);

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'achebook-apk-'));
const www = path.join(work, 'assets', 'www');
const copy = (from, to, filter) => fs.cpSync(path.join(ROOT, from), path.join(www, to), { recursive: true, filter });

const util = (f) => !/\.(md|scss|ts)$|[\\/]scss$/.test(f);

// 1. as telas, iguais às do computador, mais as bibliotecas que elas usam
fs.mkdirSync(www, { recursive: true });
fs.writeFileSync(path.join(www, 'app.html'), tabletHtml(fs.readFileSync(path.join(ROOT, 'public', 'app.html'), 'utf8')));
for (const f of ['brand.css', 'app.css', 'tablet.css']) copy(`public/css/${f}`, `css/${f}`);
for (const f of ['app.js', 'net.js', 'tablet.js', 'reader.js', 'search.js', 'shelf-arc.js', 'assinatura.js']) copy(`public/js/${f}`, `js/${f}`);
copy('public/img/favicon.svg', 'img/favicon.svg');
copy('node_modules/@fontsource-variable/literata', 'vendor/fonts/literata', util);
copy('node_modules/@fontsource-variable/bricolage-grotesque', 'vendor/fonts/bricolage', util);
copy('node_modules/jszip/dist/jszip.min.js', 'vendor/jszip/jszip.min.js');
for (const f of ['pdf.min.mjs', 'pdf.worker.min.mjs']) copy(`node_modules/pdfjs-dist/legacy/build/${f}`, `vendor/pdfjs-dist/legacy/build/${f}`);
for (const d of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) copy(`node_modules/pdfjs-dist/${d}`, `vendor/pdfjs-dist/${d}`);

// 2. recursos, código e pacote
const now = new Date();
const two = (n) => String(n).padStart(2, '0');
const code = `${now.getFullYear() % 100}${two(now.getMonth() + 1)}${two(now.getDate())}${two(now.getHours())}`;
const p = (...x) => path.join(work, ...x);
const aapt = path.join(TOOLS, win ? 'aapt2.exe' : 'aapt2');
run(aapt, ['compile', '--dir', path.join(ROOT, 'android', 'res'), '-o', p('res.zip')]);
run(aapt, ['link', '-o', p('base.apk'), '-I', JAR, '--manifest', path.join(ROOT, 'android', 'AndroidManifest.xml'), '--java', p('gen'),
  '--min-sdk-version', '29', '--target-sdk-version', '36', '--version-code', code, '--version-name', `1.0.${code}`, p('res.zip')]);
const java = (d) => fs.readdirSync(d, { recursive: true }).filter((f) => f.endsWith('.java')).map((f) => path.join(d, f));
run(jdk('javac'), ['--release', '11', '-encoding', 'UTF-8', '-Xlint:-options', '-nowarn', '-cp', JAR, '-d', p('classes'), ...java(p('gen')), ...java(path.join(ROOT, 'android', 'src'))]);
const classes = fs.readdirSync(p('classes'), { recursive: true }).filter((f) => f.endsWith('.class')).map((f) => p('classes', f));
fs.mkdirSync(p('dex'));
sdkJar('d8.jar', 'com.android.tools.r8.D8', ['--release', '--min-api', '29', '--lib', JAR, '--output', p('dex'), ...classes]);
// as telas entram pelo jar: o aapt2 do Windows grava os caminhos com \\ e o Android não acha os arquivos
run(jdk('jar'), ['uf', p('base.apk'), '-C', p('dex'), 'classes.dex', '-C', work, 'assets']);
run(path.join(TOOLS, win ? 'zipalign.exe' : 'zipalign'), ['-f', '4', p('base.apk'), p('certo.apk')]);

// 3. assinatura
const store = path.join(KEYS, 'achebook.p12');
const passFile = path.join(KEYS, 'senha.txt');
if (!fs.existsSync(store)) {
  fs.mkdirSync(KEYS, { recursive: true });
  fs.writeFileSync(passFile, crypto.randomBytes(24).toString('base64url'), { flag: 'wx' });
  run(jdk('keytool'), ['-genkeypair', '-keystore', store, '-storetype', 'PKCS12', '-storepass:file', passFile, '-alias', 'achebook', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '18250', '-dname', 'CN=acheBook']);
  console.log(`Chave nova criada em ${KEYS}. Guarde uma cópia.`);
}
fs.mkdirSync(path.join(ROOT, 'dist'), { recursive: true });
const out = path.join(ROOT, 'dist', 'acheBook-tablet.apk');
sdkJar('apksigner.jar', 'com.android.apksigner.ApkSignerTool', ['sign', '--ks', store, '--ks-pass', `file:${passFile}`, '--out', out, p('certo.apk')]);
sdkJar('apksigner.jar', 'com.android.apksigner.ApkSignerTool', ['verify', out]);
fs.rmSync(work, { recursive: true, force: true });
console.log(`Pronto: ${out} (${(fs.statSync(out).size / 1048576).toFixed(1)} MB, versão 1.0.${code})`);
