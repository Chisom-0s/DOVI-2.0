<?xml version="1.0" encoding="UTF-8"?>
<xsl:stylesheet version="2.0" 
                xmlns:html="http://www.w3.org/TR/REC-html40"
                xmlns:sitemap="http://www.sitemaps.org/schemas/sitemap/0.9"
                xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:output method="html" version="1.0" encoding="UTF-8" indent="yes"/>
  <xsl:template match="/">
    <html xmlns="http://www.w3.org/1999/xhtml" lang="en">
      <head>
        <title>DOVI — Official XML Sitemap</title>
        <meta http-equiv="Content-Type" content="text/html; charset=utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <style type="text/css">
          :root {
            --color-primary: #FF7A00;
            --color-primary-dark: #E06800;
            --color-text: #1E293B;
            --color-text-muted: #64748B;
            --color-bg: #F8FAFC;
            --color-card: #FFFFFF;
            --color-border: #E2E8F0;
          }
          * {
            box-sizing: border-box;
            margin: 0;
            padding: 0;
          }
          body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
            background-color: var(--color-bg);
            color: var(--color-text);
            line-height: 1.5;
            padding: 24px 16px;
          }
          .container {
            max-width: 1200px;
            margin: 0 auto;
          }
          .header-card {
            background-color: var(--color-card);
            border-radius: 12px;
            border: 1px solid var(--color-border);
            padding: 28px;
            margin-bottom: 24px;
            box-shadow: 0 1px 3px rgba(0,0,0,0.05);
          }
          .header-brand {
            display: flex;
            align-items: center;
            gap: 12px;
            margin-bottom: 12px;
          }
          .brand-badge {
            background: linear-gradient(135deg, #FF7A00 0%, #FF9E40 100%);
            color: #ffffff;
            font-weight: 800;
            font-size: 14px;
            padding: 4px 10px;
            border-radius: 6px;
            letter-spacing: 0.05em;
          }
          h1 {
            font-size: 26px;
            font-weight: 800;
            color: var(--color-text);
          }
          p.lead {
            font-size: 14.5px;
            color: var(--color-text-muted);
            margin-bottom: 16px;
            max-width: 800px;
          }
          .protocol-notice {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            font-size: 13px;
            background-color: #EFF6FF;
            color: #1D4ED8;
            border: 1px solid #BFDBFE;
            padding: 8px 14px;
            border-radius: 8px;
          }
          .stats-bar {
            display: flex;
            gap: 16px;
            flex-wrap: wrap;
            margin-top: 20px;
          }
          .stat-chip {
            background-color: var(--color-bg);
            border: 1px solid var(--color-border);
            padding: 10px 16px;
            border-radius: 8px;
            font-size: 13px;
          }
          .stat-chip strong {
            color: var(--color-primary-dark);
            font-size: 16px;
            margin-right: 4px;
          }
          .table-card {
            background-color: var(--color-card);
            border-radius: 12px;
            border: 1px solid var(--color-border);
            overflow: hidden;
            box-shadow: 0 1px 3px rgba(0,0,0,0.05);
          }
          table {
            width: 100%;
            border-collapse: collapse;
            text-align: left;
            font-size: 13.5px;
          }
          thead th {
            background-color: #F1F5F9;
            color: #475569;
            padding: 12px 16px;
            font-weight: 700;
            border-bottom: 1px solid var(--color-border);
            text-transform: uppercase;
            font-size: 11px;
            letter-spacing: 0.05em;
          }
          tbody tr {
            border-bottom: 1px solid var(--color-border);
            transition: background-color 150ms ease;
          }
          tbody tr:hover {
            background-color: #F8FAFC;
          }
          tbody td {
            padding: 12px 16px;
            vertical-align: middle;
          }
          .url-link {
            color: #0F172A;
            text-decoration: none;
            font-weight: 500;
            word-break: break-all;
          }
          .url-link:hover {
            color: var(--color-primary);
            text-decoration: underline;
          }
          .badge-freq {
            display: inline-block;
            padding: 3px 8px;
            border-radius: 9999px;
            font-size: 11px;
            font-weight: 600;
            background-color: #EEF2F6;
            color: #475569;
            text-transform: capitalize;
          }
          .priority-bar {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            font-weight: 600;
            font-size: 12px;
          }
          .priority-pill {
            display: inline-block;
            height: 6px;
            border-radius: 3px;
            background-color: var(--color-primary);
          }
          .date-cell {
            color: var(--color-text-muted);
            font-size: 12.5px;
            white-space: nowrap;
          }
          footer {
            margin-top: 24px;
            text-align: center;
            font-size: 12px;
            color: var(--color-text-muted);
          }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header-card">
            <div class="header-brand">
              <span class="brand-badge">DOVI</span>
              <h1>Official XML Sitemap</h1>
            </div>
            <p class="lead">
              This XML Sitemap conforms to the official Sitemaps XML protocol (sitemaps.org) and lists all publicly indexable marketplace URLs for Google Search Console, Bing Webmaster, and major search engine crawlers.
            </p>
            <div class="protocol-notice">
              <span>&#9432;</span>
              <span>Canonical Domain: <strong>https://dovishop.com</strong> | Standard Protocol: Sitemaps XML 0.9</span>
            </div>
            <div class="stats-bar">
              <div class="stat-chip">
                <strong><xsl:value-of select="count(sitemap:urlset/sitemap:url)"/></strong> Total Indexed URLs
              </div>
              <div class="stat-chip">
                <strong><xsl:value-of select="count(sitemap:urlset/sitemap:url[contains(sitemap:loc, '/products/')])"/></strong> Product Pages
              </div>
              <div class="stat-chip">
                <strong><xsl:value-of select="count(sitemap:urlset/sitemap:url[contains(sitemap:loc, '/categories/')])"/></strong> Categories
              </div>
              <div class="stat-chip">
                <strong><xsl:value-of select="count(sitemap:urlset/sitemap:url[contains(sitemap:loc, '/campaigns/')])"/></strong> Campaigns
              </div>
            </div>
          </div>

          <div class="table-card">
            <table>
              <thead>
                <tr>
                  <th style="width: 45px;">#</th>
                  <th>URL (Location)</th>
                  <th style="width: 140px;">Change Frequency</th>
                  <th style="width: 110px;">Priority</th>
                  <th style="width: 140px;">Last Modified</th>
                </tr>
              </thead>
              <tbody>
                <xsl:for-each select="sitemap:urlset/sitemap:url">
                  <tr>
                    <td style="color: var(--color-text-muted); font-size: 12px;">
                      <xsl:value-of select="position()"/>
                    </td>
                    <td>
                      <a class="url-link" href="{sitemap:loc}">
                        <xsl:value-of select="sitemap:loc"/>
                      </a>
                    </td>
                    <td>
                      <span class="badge-freq">
                        <xsl:value-of select="sitemap:changefreq"/>
                      </span>
                    </td>
                    <td>
                      <div class="priority-bar">
                        <span class="priority-pill" style="width: {number(sitemap:priority) * 35}px;"></span>
                        <span><xsl:value-of select="sitemap:priority"/></span>
                      </div>
                    </td>
                    <td class="date-cell">
                      <xsl:value-of select="sitemap:lastmod"/>
                    </td>
                  </tr>
                </xsl:for-each>
              </tbody>
            </table>
          </div>

          <footer>
            &#169; <xsl:value-of select="substring(sitemap:urlset/sitemap:url[1]/sitemap:lastmod, 1, 4)"/> DOVI (Dovigrade Ventures Ltd.) &#183; Centralized Student Marketplace
          </footer>
        </div>
      </body>
    </html>
  </xsl:template>
</xsl:stylesheet>

