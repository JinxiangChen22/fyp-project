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
  onHover: (id: string | null) => void;
}

const ArgumentNode = ({ data, selected }: NodeProps<ArgumentNodeData>) => {
  const styles = CLASSIFICATION_STYLES[data.classification];
  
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
        className="relative bg-white rounded-lg shadow-sm border transition-all"
        style={{
          borderColor: selected ? styles.border : styles.border,
          borderWidth: selected ? '2px' : '1px',
          backgroundColor: selected ? styles.bg : 'white',
        }}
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

          <div className="text-sm font-medium text-gray-700 leading-snug">
            {data.summary}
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
