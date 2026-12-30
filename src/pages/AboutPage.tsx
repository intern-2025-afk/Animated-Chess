import { APP_LICENSE, ENGINE_CREDIT, FONT_CREDITS, SOUND_CREDITS } from '../config/credits.ts';

interface AboutPageProps {
  onBack: () => void;
}

export function AboutPage({ onBack }: AboutPageProps) {
  return (
    <section className="about-page" aria-labelledby="about-title">
      <div className="about-header">
        <button type="button" className="btn-secondary btn-sm" onClick={onBack}>
          Back
        </button>
        <h1 id="about-title" className="about-title">
          About &amp; Licenses
        </h1>
      </div>

      <div className="about-body">
        <p className="about-lead">
          Chess runs directly in your browser without accounts or saved match history. Offline
          single-player matches and local recovery data stay only on your device and expire
          automatically after five minutes.
        </p>

        <section className="about-section" aria-labelledby="about-app-license-heading">
          <h2 id="about-app-license-heading" className="about-heading">
            Application &amp; Artwork Licenses
          </h2>
          <p className="about-copy">
            Application source code is free software licensed under{' '}
            <a href={APP_LICENSE.codeLicensePath} target="_blank" rel="noreferrer">
              {APP_LICENSE.codeLicense}
            </a>{' '}
            (
            <a href={APP_LICENSE.gplCanonicalUrl} target="_blank" rel="noreferrer">
              gnu.org text
            </a>
            ). Original bot emblems, player portraits, piece silhouettes, and sprite sheets remain
            under separate{' '}
            <a href={APP_LICENSE.artworkLicensePath} target="_blank" rel="noreferrer">
              {APP_LICENSE.artworkLicense}
            </a>{' '}
            terms. Source code repository and build instructions ship with the distribution package (
            <a href={APP_LICENSE.codeLicensePath} target="_blank" rel="noreferrer">
              view GPL-3.0 source terms
            </a>
            ).
          </p>
        </section>

        <section className="about-section" aria-labelledby="about-engine-heading">
          <h2 id="about-engine-heading" className="about-heading">
            Chess Engine
          </h2>
          <p className="about-copy">
            Single-player bot opponents run{' '}
            <strong>{ENGINE_CREDIT.name}</strong> locally inside your browser under the{' '}
            <a href={ENGINE_CREDIT.licensePath} target="_blank" rel="noreferrer">
              {ENGINE_CREDIT.license}
            </a>{' '}
            license. Source code:{' '}
            <a href={ENGINE_CREDIT.sourceUrl} target="_blank" rel="noreferrer">
              JavaScript build
            </a>{' '}
            and{' '}
            <a href={ENGINE_CREDIT.upstreamUrl} target="_blank" rel="noreferrer">
              upstream C++ engine
            </a>
            .
          </p>
        </section>

        <section className="about-section" aria-labelledby="about-fonts-heading">
          <h2 id="about-fonts-heading" className="about-heading">
            Typography
          </h2>
          <ul className="about-list">
            {FONT_CREDITS.map((font) => (
              <li key={font.family}>
                <strong>{font.family}</strong> ({font.role}) — {font.license} —{' '}
                <a href={font.sourceUrl} target="_blank" rel="noreferrer">
                  Source
                </a>
              </li>
            ))}
          </ul>
        </section>

        <section className="about-section" aria-labelledby="about-audio-heading">
          <h2 id="about-audio-heading" className="about-heading">
            Sound Effects (CC0 1.0 Public Domain)
          </h2>
          <ul className="about-list">
            {SOUND_CREDITS.map((item) => (
              <li key={item.label}>
                <strong>{item.label}</strong> — {item.creator} ({item.license}) —{' '}
                <a href={item.sourceUrl} target="_blank" rel="noreferrer">
                  Source
                </a>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </section>
  );
}

