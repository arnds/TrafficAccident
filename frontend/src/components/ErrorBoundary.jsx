import React from 'react'

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false, error: null, info: null }
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error }
  }
  componentDidCatch(error, info) {
    this.setState({ info })
    // سجّل أيضًا للكونسول
    console.error('💥 ErrorBoundary caught:', error, info)
  }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: 16, direction: 'rtl' }}>
          <div style={{ background: '#fee2e2', border: '1px solid #fecaca', borderRadius: 12, padding: 16 }}>
            <h2 style={{ marginTop: 0, color: '#991b1b' }}>حدث خطأ في الواجهة</h2>
            <p style={{ whiteSpace: 'pre-wrap', color: '#7f1d1d' }}>
              {String(this.state.error?.message || this.state.error)}
            </p>
            {this.state.info?.componentStack && (
              <pre style={{ background: '#111827', color: '#d1fae5', padding: 12, borderRadius: 8, maxHeight: 300, overflow: 'auto' }}>
                {this.state.info.componentStack}
              </pre>
            )}
            <button onClick={() => location.reload()} style={{ padding: '8px 16px', borderRadius: 8, background: '#2563eb', color: '#fff', border: 0 }}>
              إعادة تحميل الصفحة
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}
