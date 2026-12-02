import React, { useEffect, useRef, useState } from 'react';
import { api, Classification } from '../api';

const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 10 * 1024 * 1024;
const percent = (score: number) => `${(score * 100).toFixed(1)}%`;

const SafetyBadge: React.FC<{ score: number }> = ({ score }) =>
  score >= 0.5 ? (
    <span className="badge bg-danger">Likely NSFW ({percent(score)})</span>
  ) : (
    <span className="badge bg-success">Looks safe ({percent(1 - score)})</span>
  );

const ImageClassifier: React.FC = () => {
  const [preview, setPreview] = useState('');
  const [result, setResult] = useState<Classification | null>(null);
  const [history, setHistory] = useState<Classification[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.history()
      .then(({ history }) => setHistory(history))
      .catch((err: Error) => setError(err.message));
  }, []);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const handleFile = async (file?: File) => {
    if (!file || busy) return;
    setError('');
    if (!TYPES.includes(file.type)) return setError('Please choose a JPEG, PNG or WebP image.');
    if (file.size > MAX_BYTES) return setError('That file is too large (10 MB maximum).');
    setPreview(URL.createObjectURL(file));
    setResult(null);
    setBusy(true);
    try {
      const entry = await api.classify(file);
      setResult(entry);
      setHistory((items) => [entry, ...items].slice(0, 20));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const clearHistory = () => {
    api.clearHistory()
      .then(() => setHistory([]))
      .catch((err: Error) => setError(err.message));
  };

  return (
    <>
      <h1 className="h3 mb-3">Classify an image</h1>
      {error && <div className="alert alert-danger" role="alert">{error}</div>}
      <div className="row g-4">
        <div className="col-lg-6">
          <input
            ref={inputRef}
            type="file"
            aria-label="Choose an image"
            className="d-none"
            accept={TYPES.join(',')}
            onChange={(e) => {
              handleFile(e.target.files?.[0]);
              e.target.value = ''; // so the same file can be chosen again
            }}
          />
          <button
            type="button"
            className={`dropzone ${dragging ? 'dragging' : ''}`}
            disabled={busy}
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              handleFile(e.dataTransfer.files[0]);
            }}
          >
            {preview && <img src={preview} alt="Your upload" />}
            <span>
              <i className="bi bi-cloud-arrow-up fs-2 d-block" aria-hidden="true" />
              {preview ? 'Drop or click to try another image' : 'Drop an image here, or click to choose'}
              <small className="d-block text-muted">JPEG, PNG or WebP, up to 10 MB</small>
            </span>
          </button>
        </div>
        <div className="col-lg-6">
          <div className="card panel mb-4">
            <div className="card-body" aria-live="polite">
              <h2 className="h5">Result</h2>
              {busy && (
                <p className="mb-0">
                  <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />
                  Analysing… the first image can take a few minutes while the models download.
                </p>
              )}
              {!busy && !result && <p className="text-muted mb-0">Choose an image to see what it shows.</p>}
              {result && (
                <>
                  <p><SafetyBadge score={result.nsfwScore} /></p>
                  {result.labels.map(({ label, score }) => (
                    <div className="mb-2" key={label}>
                      <div className="d-flex justify-content-between">
                        <span>{label}</span><span>{percent(score)}</span>
                      </div>
                      <div className="progress" style={{ height: 8 }} aria-hidden="true">
                        <div className="progress-bar" style={{ width: percent(score) }} />
                      </div>
                    </div>
                  ))}
                  <small className="text-muted">Automated predictions can be wrong.</small>
                </>
              )}
            </div>
          </div>
          {history.length > 0 && (
            <div className="card panel">
              <div className="card-body">
                <div className="d-flex justify-content-between align-items-center mb-2">
                  <h2 className="h5 mb-0">Recent</h2>
                  <button className="btn btn-sm btn-outline-secondary" onClick={clearHistory}>Clear</button>
                </div>
                <ul className="list-group list-group-flush history">
                  {history.map((item) => (
                    <li key={item.id} className="list-group-item px-0 d-flex justify-content-between gap-2">
                      <span className="text-truncate">
                        <strong>{item.labels[0]?.label}</strong>{' '}
                        <span className="text-muted">{item.name}</span>
                      </span>
                      <SafetyBadge score={item.nsfwScore} />
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
};

export default ImageClassifier;
