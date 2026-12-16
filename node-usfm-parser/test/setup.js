// Mocha root hook: loads the grammar before any test runs.
// Runs once in each worker when tests run with --parallel.
const { USFMParser, Validator } = require('../src/index');

exports.mochaHooks = {
  async beforeAll() {
    await USFMParser.init();
    await Validator.init();
  },
};
