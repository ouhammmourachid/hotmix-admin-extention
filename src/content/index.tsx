import { createRoot, Root } from 'react-dom/client';
import { GenerateExcelButton, GeneratePdfButton } from './button';
import { scanAndAttachTooltips } from './tooltip';
import { enhanceColors } from './colors';

let reactRoot: Root | null = null;
let injectedContainer: HTMLDivElement | null = null;
let currentRenderedCollection: string | null = null;
let currentTargetCollection = 'orders';
let isExtensionEnabled = true;

// Helper to check if current domain is PocketBase admin
function isPocketBaseAdmin() {
  return window.location.pathname.includes('/_/');
}

// 1. Breadcrumbs / Sidebar / URL matchers to check if target collection is active
function isCollectionActive(targetCollection: string): boolean {
  const normTarget = targetCollection.trim().toLowerCase().replace(/[-_]/g, '');
  if (!normTarget) return false;

  // Method A: Check breadcrumb headings (e.g. "Collections / inventory_sales" or "Collections / orders")
  const breadcrumbs = Array.from(document.querySelectorAll('.breadcrumbs, .breadcrumb, .page-header, header, h1, h2, h3'));
  for (const el of breadcrumbs) {
    const text = (el.textContent || '').toLowerCase().replace(/[-_]/g, '');
    if (text.includes('collections') && text.includes(normTarget)) {
      return true;
    }
  }

  // Method B: Match active sidebar items text
  const activeAnchor = document.querySelector('a.active, a.selected, a.current, li.active a, li.selected a');
  if (activeAnchor) {
    const text = (activeAnchor.textContent || '').trim().toLowerCase().replace(/[-_]/g, '');
    if (text === normTarget) {
      return true;
    }
  }

  // Method C: Parse sidebar anchors and compare URL collection IDs
  const anchors = Array.from(document.querySelectorAll('a'));
  const targetAnchor = anchors.find(a => {
    const text = (a.textContent || '').trim().toLowerCase().replace(/[-_]/g, '');
    const href = a.getAttribute('href') || '';
    return text === normTarget && href.includes('collection=');
  });

  if (targetAnchor) {
    const href = targetAnchor.getAttribute('href') || '';
    const match = href.match(/[?&]collection=([^&]+)/);
    const targetId = match ? match[1] : null;

    if (targetId) {
      const hash = window.location.hash;
      const search = window.location.search;
      const hashMatch = hash.match(/[?&]collection=([^&]+)/);
      const searchMatch = search.match(/[?&]collection=([^&]+)/);
      const currentId = (hashMatch ? hashMatch[1] : null) || (searchMatch ? searchMatch[1] : null);

      if (currentId && currentId === targetId) {
        return true;
      }
    }
  }

  // Method D: Fallback document title check
  const title = document.title.toLowerCase().replace(/[-_]/g, '');
  if (title.includes(normTarget) && title.includes('pocketbase')) {
    return true;
  }

  return false;
}


// 2. Find Action Button Container in Header
interface TargetContainerInfo {
  container: Element;
  sibling: Element;
}

function findHeaderActionsContainer(): TargetContainerInfo | null {
  const buttons = Array.from(document.querySelectorAll('button, a'));

  // Search for the "API Preview" button
  const apiPreviewBtn = buttons.find(btn => {
    const txt = (btn.textContent || '').trim();
    return txt.includes('API Preview');
  });

  if (apiPreviewBtn && apiPreviewBtn.parentElement) {
    return {
      container: apiPreviewBtn.parentElement,
      sibling: apiPreviewBtn,
    };
  }

  // Fallback: search for "+ New record" or "New record"
  const newRecordBtn = buttons.find(btn => {
    const txt = (btn.textContent || '').trim();
    return txt.includes('New record');
  });

  if (newRecordBtn && newRecordBtn.parentElement) {
    return {
      container: newRecordBtn.parentElement,
      sibling: newRecordBtn,
    };
  }

  return null;
}

// 3. Mount / Unmount the Button
function removeButton() {
  if (reactRoot) {
    try {
      reactRoot.unmount();
    } catch (e) {
      console.warn('[PB Helper] React root unmount error:', e);
    }
    reactRoot = null;
  }
  if (injectedContainer) {
    injectedContainer.remove();
    injectedContainer = null;
  }
  currentRenderedCollection = null;
}

function checkAndInject() {
  if (!isPocketBaseAdmin()) return;

  if (!isExtensionEnabled) {
    removeButton();
    return;
  }

  // Determine active collection type
  const isInventorySalesActive = isCollectionActive('inventory_sales') || isCollectionActive('inventory-sales');
  const isOrdersActive = isCollectionActive(currentTargetCollection) || isCollectionActive('orders');

  let activeCollectionToRender: 'inventory_sales' | 'orders' | null = null;
  if (isInventorySalesActive) {
    activeCollectionToRender = 'inventory_sales';
  } else if (isOrdersActive) {
    activeCollectionToRender = 'orders';
  }

  if (activeCollectionToRender) {
    const targetInfo = findHeaderActionsContainer();
    if (targetInfo) {
      const { container, sibling } = targetInfo;

      // If button container already exists, is attached, and renders the same collection, keep it
      if (injectedContainer && document.body.contains(injectedContainer) && currentRenderedCollection === activeCollectionToRender) {
        return;
      }

      // If container became stale or collection changed, remove old root
      if (injectedContainer) {
        removeButton();
      }

      // Create injection point
      injectedContainer = document.createElement('div');
      injectedContainer.style.display = 'inline-block';
      injectedContainer.id = 'pb-helper-injected-root';

      // Insert adjacent to existing buttons
      container.insertBefore(injectedContainer, sibling);

      // Render React component according to collection
      reactRoot = createRoot(injectedContainer);
      currentRenderedCollection = activeCollectionToRender;

      if (activeCollectionToRender === 'inventory_sales') {
        reactRoot.render(<GeneratePdfButton collectionName="inventory_sales" />);
      } else {
        reactRoot.render(<GenerateExcelButton collectionName={currentTargetCollection} />);
      }
    } else {
      removeButton();
    }
  } else {
    removeButton();
  }
}

// Debounce execution of checks during dense DOM mutation bursts
let debounceTimeout: number | null = null;
function handleDomMutation() {
  if (debounceTimeout !== null) {
    window.clearTimeout(debounceTimeout);
  }
  debounceTimeout = window.setTimeout(() => {
    checkAndInject();
    scanAndAttachTooltips();
    enhanceColors();
    debounceTimeout = null;
  }, 120);
}

// 4. Load Settings & Sync Listeners
function loadSettings() {
  chrome.storage.sync.get({
    targetCollection: 'orders',
    enabled: true
  }, (items) => {
    currentTargetCollection = items.targetCollection;
    isExtensionEnabled = items.enabled;
    checkAndInject();
    scanAndAttachTooltips();
    enhanceColors();
  });
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'sync') {
    if (changes.targetCollection) {
      currentTargetCollection = changes.targetCollection.newValue;
    }
    if (changes.enabled) {
      isExtensionEnabled = changes.enabled.newValue;
    }
    checkAndInject();
  }
});

// Initialize observation
if (isPocketBaseAdmin()) {
  loadSettings();

  const observer = new MutationObserver(handleDomMutation);
  observer.observe(document.body, {
    childList: true,
    subtree: true
  });
}
