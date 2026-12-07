import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import scenarios from '../demo/public-access-scenarios.json'
import './public-access-demo.css'

const categories = ['Public Access', 'Protected Access', 'Security Testing']
const actualCheckStatus = 'BLOCKED'

function StatusBadge({ status }) {
  return <span className={`demo-status demo-status--${status.toLowerCase()}`}>{status}</span>
}

function getSimulationReport() {
  const results = scenarios.map((scenario) => ({
    ...scenario,
    actualStatus: scenario.simulatedStatus,
    result: scenario.simulatedStatus === scenario.expectedStatus ? 'PASS' : 'FAIL',
    source: 'MOCK SIMULATION',
  }))
  const summary = results.reduce(
    (counts, result) => {
      counts.total += 1
      counts[result.result.toLowerCase()] += 1
      return counts
    },
    { total: 0, pass: 0, fail: 0, blocked: 0 },
  )
  return { results, summary }
}

function TestTable({ results, title, mode }) {
  return (
    <section className="demo-section" aria-labelledby={`${mode}-${title.replaceAll(' ', '-')}`}>
      <div className="demo-section__heading">
        <div>
          <p className="eyebrow">{mode === 'simulation' ? 'Mock simulation' : 'HTTP aktual'}</p>
          <h2 id={`${mode}-${title.replaceAll(' ', '-')}`}>{title}</h2>
        </div>
        <span>{results.length} test case</span>
      </div>
      <div className="demo-table-wrap">
        <table className="demo-table">
          <thead>
            <tr>
              <th>Nama pengujian</th>
              <th>Endpoint</th>
              <th>Method</th>
              <th>Authorization Header</th>
              <th>Expected</th>
              <th>Actual</th>
              <th>Hasil</th>
            </tr>
          </thead>
          <tbody>
            {results.map((result) => (
              <tr key={`${mode}-${result.id}`}>
                <td>{result.name}</td>
                <td><code>{result.endpoint}</code></td>
                <td><code>{result.method}</code></td>
                <td>{result.authorization}</td>
                <td>{result.expectedStatus}</td>
                <td>{mode === 'simulation' ? result.actualStatus : '—'}</td>
                <td>
                  {mode === 'simulation'
                    ? <StatusBadge status={result.result} />
                    : <StatusBadge status={actualCheckStatus} />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function RequestExamples() {
  const [selected, setSelected] = useState('GET')
  const examples = {
    GET: 'curl -i http://localhost:8080/products',
    POST: 'curl -i -X POST http://localhost:8080/carts -H "Content-Type: application/json" -d "{}"',
    PUT: 'curl -i -X PUT http://localhost:8080/carts/items/99 -H "Content-Type: application/json" -d "{\\"quantity\\":2}"',
    DELETE: 'curl -i -X DELETE http://localhost:8080/orders/99',
  }

  return (
    <section className="demo-section" aria-labelledby="request-example-title">
      <div className="demo-section__heading">
        <div>
          <p className="eyebrow">Contoh request</p>
          <h2 id="request-example-title">Tanpa Authorization header</h2>
        </div>
        <span>Contoh saja · tidak dijalankan</span>
      </div>
      <div className="demo-methods" role="tablist" aria-label="HTTP method">
        {Object.keys(examples).map((method) => (
          <button
            aria-selected={selected === method}
            className={selected === method ? 'is-selected' : ''}
            key={method}
            onClick={() => setSelected(method)}
            role="tab"
            type="button"
          >
            {method}
          </button>
        ))}
      </div>
      <pre className="demo-code"><code>{examples[selected]}</code></pre>
      <p className="demo-note">
        Keempat contoh di atas hanya ditampilkan sebagai bahan belajar. Halaman
        demo melewati pemulihan sesi dan tidak mengirim request API ke service
        atau database.
      </p>
    </section>
  )
}

export default function PublicAccessDemoPage() {
  const { results, summary } = useMemo(getSimulationReport, [])
  const grouped = useMemo(
    () => Object.fromEntries(categories.map((category) => [
      category,
      results.filter((result) => result.category === category),
    ])),
    [results],
  )

  return (
    <main className="page public-demo">
      <nav className="breadcrumbs" aria-label="Breadcrumb">
        <Link to="/">Beranda</Link>
        <span aria-hidden="true">/</span>
        <span>Demo pengujian akses</span>
      </nav>
      <header className="public-demo__hero">
        <p className="eyebrow">Isolated demo · Mock response</p>
        <h1>Public Access Testing</h1>
        <p>
          Contoh laporan akses publik, endpoint terproteksi, dan skenario
          keamanan. Ini simulasi terisolasi—tidak ada request API yang dikirim
          dan tidak ada akun atau data yang dibuat.
        </p>
        <div className="public-demo__notice" role="note">
          <strong>SIMULASI, BUKAN HASIL HTTP AKTUAL</strong>
          <span>
            Kolom “Actual” pada laporan simulasi berasal dari mock. Pengujian
            HTTP aktual belum dijalankan dan ditandai BLOCKED.
          </span>
        </div>
      </header>

      <section className="demo-metrics" aria-label="Ringkasan simulasi">
        {[
          ['Total test case', summary.total, 'total'],
          ['PASS simulasi', summary.pass, 'pass'],
          ['FAIL simulasi', summary.fail, 'fail'],
          ['BLOCKED aktual', results.length, 'blocked'],
        ].map(([label, value, tone]) => (
          <article className={`demo-metric demo-metric--${tone}`} key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </article>
        ))}
      </section>

      <nav className="demo-category-nav" aria-label="Kategori test">
        {categories.map((category) => (
          <a href={`#demo-${category.toLowerCase().replaceAll(' ', '-')}`} key={category}>
            {category}
            <span>{grouped[category].length}</span>
          </a>
        ))}
      </nav>

      {categories.map((category) => (
        <div id={`demo-${category.toLowerCase().replaceAll(' ', '-')}`} key={category}>
          <TestTable
            mode="simulation"
            results={grouped[category]}
            title={category}
          />
        </div>
      ))}

      <RequestExamples />

      <section className="demo-section" aria-labelledby="actual-report-title">
        <div className="demo-section__heading">
          <div>
            <p className="eyebrow">Laporan terpisah</p>
            <h2 id="actual-report-title">Pengujian HTTP aktual</h2>
          </div>
          <StatusBadge status="BLOCKED" />
        </div>
        <p className="demo-note">
          Tidak ada request aktual yang dikirim oleh demo ini. Karena itu status
          aktual untuk setiap skenario adalah BLOCKED, bukan PASS atau hasil
          mock. Jalankan pengujian integrasi terpisah pada environment yang
          memang disiapkan untuk testing sebelum menyimpulkan perilaku server.
        </p>
        <TestTable
          mode="actual"
          results={results}
          title="Status aktual (belum dijalankan)"
        />
      </section>
    </main>
  )
}
