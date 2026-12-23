import React from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, Route, Routes } from 'react-router-dom';
import { SettingsProvider } from './contexts/SettingsContext.jsx';
import { SitesLanguageProvider } from './i18n/index.js';
import WebsiteSolutionsPage from './pages/WebsiteSolutionsPage.jsx';
import AfterDarkPage from './pages/AfterDarkPage.jsx';
import './index.css';

createRoot(document.getElementById('root')).render(
  <HashRouter>
    <SettingsProvider>
      <SitesLanguageProvider>
        <Routes>
          <Route path="/websites/:category/:subcategory?" element={<WebsiteSolutionsPage />} />
          <Route path="/after-dark" element={<AfterDarkPage />} />
          <Route path="*" element={<WebsiteSolutionsPage />} />
        </Routes>
      </SitesLanguageProvider>
    </SettingsProvider>
  </HashRouter>
);
