// Catalog section bar: page heading + Serial/Rows mode switch (preview).
export function CatalogHeader({ heading, showToggle, rowsMode, onToggleRows }) {
  return (
    <div className="page-tools catalog-bar">
      <h1>{heading}</h1>
      {showToggle && (
        <div className="toggle-wrap">
          <span className={rowsMode ? 'off' : ''}>Serial</span>
          <button type="button" role="switch" aria-checked={rowsMode} aria-label="Rows mode"
            className={`switch${rowsMode ? ' on' : ''}`} onClick={onToggleRows} />
          <span className={rowsMode ? '' : 'off'}>Rows</span>
        </div>
      )}
    </div>
  );
}
