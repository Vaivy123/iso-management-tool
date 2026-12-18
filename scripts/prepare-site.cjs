const { copyFile, mkdir } = require('node:fs/promises');
const { build } = require('esbuild');

async function prepareSite() {
  const output = 'site-dist';
  await mkdir(output, { recursive: true });
  const assets = [
    'style.css', 'access.js', 'certification.js', 'transition.js', 'audits.js', 'forms.js', 'registers.js',
    'deliverables.js', 'reviews.js', 'documents.js', 'administration.js', 'app.js',
  ];
  await Promise.all([
    ...assets.map((file) => copyFile(file, `${output}/${file}`)),
    copyFile('hosted/sign-in.html', `${output}/index.html`),
    copyFile('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', `${output}/inter.woff2`),
    build({ entryPoints: ['hosted/auth.js'], outfile: `${output}/workspace-auth.js`, bundle: true, format: 'esm' }),
  ]);
}

prepareSite().catch(() => {
  console.error('Could not prepare the public workspace assets.');
  process.exitCode = 1;
});
