import React, { memo } from 'react';
import { Handle, Position, NodeProps } from 'reactflow';
import {
  ClassificationType,
  CLASSIFICATION_STYLES,
  CLASSIFICATION_LABELS
} from '@/lib/argumentAnalyzer';

interface ArgumentNodeData {
  label: string;
  classification: ClassificationType;
  summary: string;
  confidence: number;
  strengthScore?: number;  // 0-1, argument strength
  onHover?: (id: string | null) => void;
  onNodeClick?: (nodeId: string) => void;
}

const ArgumentNode = ({ id, data, selected }: NodeProps<ArgumentNodeData>) => {
  const styles = CLASSIFICATION_STYLES[data.classification];

  // Calculate border width based on strength score (2px to 6px)
  const strengthScore = data.strengthScore ?? 0.5;
  const borderWidth = 2 + strengthScore * 4;

  const handleClick = (e: React.MouseEvent) => {
    // Prevent event bubbling to ReactFlow's node click
    e.stopPropagation();
    data.onNodeClick?.(id);
  };

  return (
    <div
      className="relative group transition-all duration-200"
      onMouseEnter={() => data.onHover?.(data.label)}
      onMouseLeave={() => data.onHover?.(null)}
      style={{
        minWidth: '240px',
        maxWidth: '280px',
      }}
    >
      {/* Glow effect on selection */}
      {selected && (
        <div
          className="absolute -inset-2 rounded-lg opacity-50 blur-sm transition-opacity"
          style={{ backgroundColor: styles.border }}
        />
      )}

      <div
        className="relative bg-white rounded-lg shadow-sm transition-all cursor-pointer hover:shadow-md"
        onClick={handleClick}
        style={{
          borderColor: styles.border,
          borderWidth: `${borderWidth}px`,
          borderStyle: 'solid',
          backgroundColor: selected ? styles.bg : 'white',
        }}
        title="Click to analyze and edit"
      >
        {/* Header line */}
        <div
          className="h-1 w-full rounded-t-lg"
          style={{ backgroundColor: styles.border }}
        />

        <div className="p-3">
          <div className="flex items-center justify-between mb-1">
            <span
              className="text-xs font-bold uppercase tracking-wider"
              style={{ color: styles.text }}
            >
              {CLASSIFICATION_LABELS[data.classification]}
            </span>
            <span className="text-[10px] text-gray-400 bg-gray-50 px-1.5 py-0.5 rounded">
              {Math.round(data.confidence * 100)}%
            </span>
          </div>

          <div
            className="text-sm font-medium text-gray-700 leading-snug overflow-hidden"
            style={{
              display: '-webkit-box',
              WebkitLineClamp: 3,
              WebkitBoxOrient: 'vertical',
              wordBreak: 'break-word',
            }}
            title={data.summary}
          >
            {data.summary}
          </div>

          {/* Strength indicator bar */}
          <div className="mt-2 flex items-center gap-2">
            <div className="flex-1 bg-gray-100 rounded-full h-1">
              <div
                className="h-1 rounded-full transition-all duration-300"
                style={{
                  width: `${strengthScore * 100}%`,
                  backgroundColor: strengthScore >= 0.7 ? '#10b981' : strengthScore >= 0.4 ? '#f59e0b' : '#ef4444'
                }}
              />
            </div>
            <span className="text-[9px] text-gray-400">
              {strengthScore >= 0.7 ? 'Strong' : strengthScore >= 0.4 ? 'Moderate' : 'Weak'}
            </span>
          </div>
        </div>

        {/* Handles for Horizontal Layout: Left (Target) -> Right (Source) */}
        <Handle
          type="target"
          position={Position.Left}
          className="!w-3 !h-3 !bg-gray-400 !border-2 !border-white hover:!bg-blue-500 transition-colors"
        />
        <Handle
          type="source"
          position={Position.Right}
          className="!w-3 !h-3 !bg-gray-400 !border-2 !border-white hover:!bg-blue-500 transition-colors"
        />
      </div>
    </div>
  );
};

export default memo(ArgumentNode);
