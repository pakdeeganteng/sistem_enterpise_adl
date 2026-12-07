const scenarios = require('../../ecommerce-ui/src/demo/public-access-scenarios.json')

function createMockResponse(scenario) {
  return {
    status: scenario.simulatedStatus,
    body: { simulated: true, scenarioId: scenario.id },
  }
}

function runPublicAccessDemo() {
  return scenarios.map((scenario) => {
    const response = createMockResponse(scenario)
    return {
      ...scenario,
      actualStatus: response.status,
      result: response.status === scenario.expectedStatus ? 'PASS' : 'FAIL',
      source: 'MOCK SIMULATION',
    }
  })
}

function summarize(results) {
  return results.reduce(
    (summary, result) => {
      summary.total += 1
      summary[result.result.toLowerCase()] += 1
      return summary
    },
    { total: 0, pass: 0, fail: 0, blocked: 0 },
  )
}

module.exports = { runPublicAccessDemo, summarize }
