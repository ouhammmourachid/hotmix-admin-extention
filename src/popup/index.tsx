import React, { useState, useEffect } from 'react';
import { createRoot } from 'react-dom/client';

const Popup: React.FC = () => {
  const [enabled, setEnabled] = useState(true);
  const [targetCollection, setTargetCollection] = useState('orders');
  const [showToast, setShowToast] = useState(false);
  const [isTabActive, setIsTabActive] = useState(false);

  useEffect(() => {
    // Load configurations from Chrome Sync Storage
    chrome.storage.sync.get({
      targetCollection: 'orders',
      enabled: true
    }, (items) => {
      setTargetCollection(items.targetCollection);
      setEnabled(items.enabled);
    });

    // Check if the current focused page is a PocketBase admin console
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const activeTab = tabs[0];
      if (activeTab && activeTab.url && activeTab.url.includes('/_/')) {
        setIsTabActive(true);
      }
    });
  }, []);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    chrome.storage.sync.set({
      targetCollection: targetCollection.trim(),
      enabled: enabled
    }, () => {
      setShowToast(true);
      setTimeout(() => setShowToast(false), 2500);
    });
  };

  return (
    <div className="popup-container">
      {showToast && (
        <div className="toast">
          <svg style={{ width: '14px', height: '14px' }} fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M5 13l4 4L19 7" />
          </svg>
          Settings Saved!
        </div>
      )}

      <header className="header">
        <svg className="header-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z" />
        </svg>
        <h1>PB Helper</h1>
        <span>v1.0</span>
      </header>

      <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div className="form-control-row">
          <label htmlFor="enabled-toggle">Enable Helper</label>
          <label className="switch">
            <input
              id="enabled-toggle"
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
            />
            <span className="slider"></span>
          </label>
        </div>

        <div className="form-group">
          <label htmlFor="collection-input" className="form-label">Target Collection</label>
          <input
            id="collection-input"
            className="input-text"
            type="text"
            value={targetCollection}
            onChange={(e) => setTargetCollection(e.target.value)}
            placeholder="e.g. orders"
            required
            disabled={!enabled}
          />
        </div>

        <button type="submit" className="btn-save">
          <svg style={{ width: '16px', height: '16px' }} fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" />
          </svg>
          Save Configuration
        </button>
      </form>

      <div className="status-indicator">
        <div className={`status-dot ${isTabActive && enabled ? 'active' : ''}`}></div>
        <span>
          {isTabActive 
            ? (enabled ? 'Connected to PocketBase Admin' : 'Helper is Disabled') 
            : 'Open PocketBase Admin panel to use'}
        </span>
      </div>
    </div>
  );
};

const rootEl = document.getElementById('root');
if (rootEl) {
  const root = createRoot(rootEl);
  root.render(<Popup />);
}
