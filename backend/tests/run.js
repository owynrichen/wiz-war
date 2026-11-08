async function main() {
  await require('./test_assets_api.js');
  await require('./test_version.js');

  console.log('backend tests passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
