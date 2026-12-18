export function PackageLoader() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center" role="status" aria-label="Loading">
      <svg id="svg-loader" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="76" height="76" role="img" aria-label="PackagePro loader" className="animate-pulse">
        <g fill="none" strokeLinejoin="round" strokeLinecap="round">
          <polygon points="32,7 54,19 54,45 32,57 10,45 10,19" stroke="#D6D0C2" strokeWidth="3" />
          <polygon className="loader-path" points="32,7 54,19 54,45 32,57 10,45 10,19" stroke="#142D3B" strokeWidth="3.2" />
          <path className="loader-p" d="M24 23 v20 M24 23 h9 a5.5 5.5 0 0 1 0 11 h-9" stroke="#087F68" strokeWidth="4" />
        </g>
      </svg>
    </div>
  )
}
