const { copyFile, mkdir, readFile, writeFile } = require('node:fs/promises');
const { resolve } = require('node:path');
const { build } = require('esbuild');

async function prepareSite() {
  const output = 'site-dist';
  await mkdir(output, { recursive: true });
  const publicPage = (await readFile('index.html', 'utf8'))
    .replace('<script src="session.js"></script>', '<script src="/browser-workspace.js"></script>')
    .replace('<script src="audit-pack.js"></script>', '')
    .replace('<script src="app.js"></script>', '');
  const assets = [
    'style.css', 'access.js', 'certification.js', 'transition.js', 'audits.js', 'forms.js', 'registers.js',
    'deliverables.js', 'reviews.js', 'documents.js', 'administration.js', 'app.js',
  ];
  await Promise.all([
    ...assets.map((file) => copyFile(file, `${output}/${file}`)),
    writeFile(`${output}/index.html`, publicPage),
    copyFile('hosted/sign-in.html', `${output}/sign-in.html`),
    build({
      entryPoints: ['hosted/browser-workspace.cjs'], outfile: `${output}/browser-workspace.js`,
      bundle: true, platform: 'browser', minify: true,
      plugins: [{
        name: 'browser-workspace',
        setup(builder) {
          builder.onResolve({ filter: /^(node:crypto|node:util|\.\/(permissions|acufore|project-records))$/ },
            () => ({ path: resolve('hosted/browser-support.cjs') }));
        },
      }],
    }),
    copyFile('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', `${output}/inter.woff2`),
    build({ entryPoints: ['hosted/auth.js'], outfile: `${output}/workspace-auth.js`, bundle: true, format: 'esm' }),
  ]);
}

prepareSite().catch(() => {
  console.error('Could not prepare the public workspace assets.');
  process.exitCode = 1;
});
