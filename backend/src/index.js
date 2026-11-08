const { createApp } = require('./app');

const port = process.env.PORT || 8080;
const app = createApp();

app.listen(port, () => console.log(`wizwar backend ${require('./version').getVersion()} listening on ${port}`));
