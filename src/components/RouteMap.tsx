import mapSurface from '../assets/map_surface.webp';
import {EDGES, MAP_SIZE, NODES, nodeOf} from '../lib/zeroDrain';

interface RouteMapProps {
  origin: string;
  dest: string;
  path: string[];
  dimmedPath?: string[];
  marker?: {x: number; y: number};
  headingDeg?: number;
}

const pointsOf = (path: string[]) => path.map(id => `${nodeOf(id).x_mm},${nodeOf(id).y_mm}`).join(' ');

/** 인쇄한 미니어처 맵 그림 위에 경로와 상자를 그린다. 그림은 tools/build_app_map.py가 만들고 좌표가 같다. */
export function RouteMap({origin, dest, path, dimmedPath, marker, headingDeg = 0}: RouteMapProps) {
  return (
    <div className="rounded-2xl border-2 border-[#111827] bg-slate-50 p-1.5">
      <svg viewBox={`0 0 ${MAP_SIZE[0]} ${MAP_SIZE[1]}`} className="w-full h-auto block" role="img" aria-label={`${nodeOf(origin).name}에서 ${nodeOf(dest).name}까지의 경로 지도`}>
        <image href={mapSurface} width={MAP_SIZE[0]} height={MAP_SIZE[1]} />
        {dimmedPath && <polyline points={pointsOf(dimmedPath)} fill="none" stroke="#e2e8f0" strokeWidth="9" strokeDasharray="16 14" />}
        <polyline points={pointsOf(path)} fill="none" stroke="#fb3b64" strokeWidth="16" strokeLinecap="round" strokeLinejoin="round" />
        {EDGES.filter(edge => edge.module).map(edge => {
          const a = nodeOf(edge.from), b = nodeOf(edge.to), x = (a.x_mm + b.x_mm) / 2, y = (a.y_mm + b.y_mm) / 2;
          return (
            <g key={edge.module}>
              <rect x={x - 70} y={y - 20} width="140" height="40" rx="12" fill="#ffe4e6" stroke="#e11d48" strokeWidth="3" />
              <text x={x} y={y + 9} textAnchor="middle" fontSize="25" fontWeight="800" fill="#be123c">언덕 {edge.angle_deg}°</text>
            </g>
          );
        })}
        {NODES.map(node => {
          const isEnd = node.id === origin || node.id === dest;
          const color = node.id === dest ? '#e11d48' : node.id === origin ? '#111827' : node.station ? '#16a34a' : '#64748b';
          return (
            <g key={node.id}>
              <circle cx={node.x_mm} cy={node.y_mm} r={isEnd ? 25 : 23} fill={color} stroke="#fff" strokeWidth="4" />
              {node.station && <text x={node.x_mm} y={node.y_mm + 8} textAnchor="middle" fontSize="22" fontWeight="800" fill="#fff">{node.station}</text>}
              <text x={node.x_mm} y={node.y_mm - 30} textAnchor="middle" fontSize="27" fontWeight="800" fill="#111827" stroke="#f8fafc" strokeWidth="7" paintOrder="stroke">{node.name}</text>
            </g>
          );
        })}
        {marker && (
          <g transform={`translate(${marker.x} ${marker.y}) rotate(${headingDeg})`}>
            <circle r="27" fill="#2563eb" stroke="#fff" strokeWidth="6" />
            <path d="M-9 -12 L14 0 L-9 12 Z" fill="#fff" />
          </g>
        )}
      </svg>
    </div>
  );
}
