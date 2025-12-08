"use client";

import React, { useEffect, useCallback } from 'react';
import ReactFlow, {
  Node,
  Edge,
  Controls,
  Background,
  MiniMap,
  useNodesState,
  useEdgesState,
  MarkerType,
  NodeTypes,
  EdgeMouseHandler,
} from 'reactflow';
import 'reactflow/dist/style.css';

import { AnalysisState, ClassificationType } from '@/lib/argumentAnalyzer';
import { DependencyGraph, DependencyNode } from '@/lib/types';
import { getCoherenceColor } from '@/lib/argumentTypes';
import { analyzeStrength } from '@/lib/argumentStrength';
import ArgumentNode from './mindmap/ArgumentNode';

// Cache for strength scores to avoid recalculating
const strengthCache = new Map<string, number>();

function getStrengthScore(text: string, classification: ClassificationType, cacheKey: string): number {
  if (strengthCache.has(cacheKey)) {
    return strengthCache.get(cacheKey)!;
  }
  const analysis = analyzeStrength(text, classification);
  strengthCache.set(cacheKey, analysis.score);
  return analysis.score;
}

// Node click data for strength panel
export interface NodeClickData {
  nodeId: string;
  nodeText: string;
  nodeType: ClassificationType;
}

// Edge click data for suggestion panel
export interface EdgeClickData {
  edgeId: string;
  sourceId: string;
  targetId: string;
  sourceText: string;
  targetText: string;
  sourceType: ClassificationType;
  targetType: ClassificationType;
  coherenceScore: number;
}

interface MindMapGraphProps {
  analysisState?: AnalysisState | null;
  graph?: DependencyGraph;
  activeNodeId: string | null;
  onNodeSelect: (nodeId: string | null) => void;
  onNodeHover?: (nodeId: string | null) => void;
  onEdgeClick?: (data: EdgeClickData) => void;
  onNodeContentClick?: (data: NodeClickData) => void;
  className?: string;
}

// Custom Node Types
const nodeTypes: NodeTypes = {
  argument: ArgumentNode,
};

// Layout Constants
const NODE_WIDTH = 260;
const NODE_HEIGHT = 100;
const X_SPACING = 400;
const Y_SPACING = 200;

const LABEL_TO_CLASSIFICATION_MAP: Record<string, ClassificationType> = {
  main: "main_argument",
  thesis: "main_argument",
  claim: "main_argument",
  root: "main_argument",
  key: "key_point",
  keyword: "key_point",
  idea: "key_point",
  elaboratedBy: "key_point",
  support: "supporting_evidence",
  evidence: "supporting_evidence",
  supportingArgument: "supporting_evidence",
  discussion: "discussion",
  counter: "counter_argument",
  rebuttal: "counter_argument",
  opposition: "counter_argument",
  counterArgument: "counter_argument",
  refute: "counter_evidence",
  refutation: "counter_evidence",
  critique: "counter_evidence",
  draft: "draft"
};

function getNodeClassification(node: DependencyNode): ClassificationType {
  const label = node.metadata?.label || node.type || 'discussion';
  const normalized = String(label).trim().toLowerCase();
  if (LABEL_TO_CLASSIFICATION_MAP[normalized]) return LABEL_TO_CLASSIFICATION_MAP[normalized];
  if (normalized.includes('evidence') || normalized.includes('support')) return 'supporting_evidence';
  if (normalized.includes('counter')) return 'counter_argument';
  if (normalized.includes('topic') || normalized.includes('thesis')) return 'main_argument';
  return 'discussion';
}

/**
 * Calculate coherence between two nodes using RST (Rhetorical Structure Theory) inspired approach
 * Based on Mann & Thompson (1988) - coherence depends on:
 * 1. Lexical overlap (shared vocabulary)
 * 2. Rhetorical relation type (supports, counters, etc.)
 * 3. Discourse markers (transition words)
 */
function calculateLegacyCoherence(parentNode: DependencyNode, childNode: DependencyNode | undefined): number {
  if (!childNode) return 0.5;

  const parentText = (parentNode.text || parentNode.prompt || '').toLowerCase();
  const childText = (childNode.text || childNode.prompt || '').toLowerCase();

  if (!parentText || !childText) return 0.5;

  // 1. Lexical overlap (Jaccard similarity) - RST nucleus-satellite coherence
  const stopWords = new Set([
    'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been', 'have', 'has', 'had',
    'do', 'does', 'did', 'will', 'would', 'could', 'should', 'may', 'might', 'can',
    'to', 'of', 'in', 'for', 'on', 'with', 'at', 'by', 'from', 'as', 'into', 'through',
    'and', 'but', 'or', 'if', 'because', 'while', 'although', 'this', 'that', 'it', 'its'
  ]);

  const getWords = (text: string) =>
    text.replace(/[^\w\s]/g, '').split(/\s+/).filter(w => w.length > 2 && !stopWords.has(w));

  const parentWords = new Set(getWords(parentText));
  const childWords = new Set(getWords(childText));

  const intersection = new Set([...parentWords].filter(w => childWords.has(w)));
  const union = new Set([...parentWords, ...childWords]);
  const lexicalOverlap = union.size > 0 ? intersection.size / union.size : 0;

  // 2. Discourse markers detection (RST relation indicators)
  const coherenceMarkers = [
    'therefore', 'thus', 'hence', 'consequently', 'as a result',
    'furthermore', 'moreover', 'additionally', 'in addition',
    'for example', 'for instance', 'specifically', 'in particular',
    'similarly', 'likewise', 'however', 'nevertheless', 'nonetheless',
    'because', 'since', 'due to', 'first', 'second', 'third', 'finally',
    'according to', 'based on', 'research shows', 'studies indicate'
  ];

  const hasMarker = coherenceMarkers.some(marker => childText.includes(marker));
  const markerBonus = hasMarker ? 0.15 : 0;

  // 3. Rhetorical relation type bonus (RST relation strength)
  const childType = getNodeClassification(childNode);
  const relationBonus: Record<string, number> = {
    'supporting_evidence': 0.25,  // Strong elaboration relation
    'key_point': 0.2,             // Direct support relation
    'discussion': 0.15,           // Elaboration relation
    'counter_argument': 0.1,      // Contrast relation (still coherent)
    'counter_evidence': 0.05,     // Antithesis relation
    'draft': 0.05,
    'main_argument': 0.2
  };
  const relBonus = relationBonus[childType] || 0.1;

  // Combine scores with weights based on RST theory
  const baseScore = lexicalOverlap * 0.5;  // 50% from lexical coherence
  const totalScore = baseScore + markerBonus + relBonus;

  // Normalize to 0-1 range with minimum floor of 0.2
  return Math.min(1, Math.max(0.2, totalScore));
}

function restructureGraph(originalGraph: DependencyGraph): DependencyGraph {
  if (!originalGraph || Object.keys(originalGraph).length === 0) return originalGraph;
  const graph: DependencyGraph = JSON.parse(JSON.stringify(originalGraph));
  const allIds = new Set(Object.keys(graph));
  const childIds = new Set<string>();
  Object.values(graph).forEach(node => node.children.forEach(childId => childIds.add(childId)));
  const rootIds = Array.from(allIds).filter(id => !childIds.has(id));
  if (rootIds.length === 0 && allIds.size > 0) rootIds.push(Array.from(allIds)[0]);

  rootIds.forEach(rootId => {
    const root = graph[rootId];
    if (!root || !root.children) return;
    const newChildren: string[] = [];
    let currentParentId: string | null = null;
    for (const childId of root.children) {
      const child = graph[childId];
      if (!child) continue;
      const classification = getNodeClassification(child);
      if (classification === 'key_point' || classification === 'counter_argument') {
        currentParentId = childId;
        newChildren.push(childId);
      } else if (['supporting_evidence', 'counter_evidence', 'discussion', 'draft'].includes(classification)) {
        if (currentParentId) {
          const parentNode = graph[currentParentId];
          if (parentNode) {
             if (!parentNode.children.includes(childId)) parentNode.children.push(childId);
             child.parent = currentParentId;
          } else { newChildren.push(childId); }
        } else { newChildren.push(childId); }
      } else { newChildren.push(childId); }
    }
    root.children = newChildren;
  });
  return graph;
}

export default function MindMapGraph({
  analysisState,
  graph,
  activeNodeId,
  onNodeSelect,
  onNodeHover,
  onEdgeClick,
  onNodeContentClick,
  className = ""
}: MindMapGraphProps) {
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);

  // Store edge metadata for click handling
  const edgeMetadataRef = React.useRef<Map<string, EdgeClickData>>(new Map());

  const calculateLayout = useCallback((inputGraph: DependencyGraph) => {
    if (!inputGraph || Object.keys(inputGraph).length === 0) return { nodes: [], edges: [], edgeMetadata: new Map<string, EdgeClickData>() };
    const currentGraph = restructureGraph(inputGraph);
    const flowNodes: Node[] = [];
    const flowEdges: Edge[] = [];
    const edgeMetadata = new Map<string, EdgeClickData>();
    const allIds = new Set(Object.keys(currentGraph));
    const childIds = new Set<string>();
    Object.values(currentGraph).forEach(node => node.children.forEach(childId => childIds.add(childId)));
    const rootIds = Array.from(allIds).filter(id => !childIds.has(id));
    if (rootIds.length === 0 && allIds.size > 0) rootIds.push(Array.from(allIds)[0]);

    let currentY = 0;
    const visited = new Set<string>();

    const layoutNode = (nodeId: string, depth: number): number => {
      if (visited.has(nodeId)) return currentY;
      visited.add(nodeId);
      const node = currentGraph[nodeId];
      if (!node) return currentY;
      const children = node.children || [];
      let yPos = 0;
      if (children.length === 0) {
        yPos = currentY;
        currentY += Y_SPACING;
      } else {
        const childYs = children.map(childId => layoutNode(childId, depth + 1));
        if (childYs.length > 0) {
          const minChildY = Math.min(...childYs);
          const maxChildY = Math.max(...childYs);
          yPos = (minChildY + maxChildY) / 2;
        } else {
            yPos = currentY;
            currentY += Y_SPACING;
        }
      }

      const classification = getNodeClassification(node);
      const nodeText = node.text || node.prompt || 'Untitled Node';
      const strengthScore = getStrengthScore(nodeText, classification, `legacy-${nodeId}-${nodeText.slice(0, 50)}`);

      flowNodes.push({
        id: nodeId,
        type: 'argument',
        position: { x: depth * X_SPACING, y: yPos },
        selected: nodeId === activeNodeId,
        data: {
          label: nodeId,
          classification,
          summary: nodeText,
          confidence: 1.0,
          strengthScore,
          onHover: (id: string | null) => onNodeHover?.(id ? nodeId : null),
          onNodeClick: (id: string) => {
            onNodeContentClick?.({
              nodeId: id,
              nodeText,
              nodeType: classification
            });
          },
        },
      });
      children.forEach(childId => {
        const childNode = currentGraph[childId];
        // Calculate coherence for legacy graph using RST-inspired approach
        const coherenceStrength = calculateLegacyCoherence(node, childNode);
        const edgeColor = getCoherenceColor(coherenceStrength);
        const strokeWidth = 2 + coherenceStrength * 2;
        const edgeId = `e-${nodeId}-${childId}`;

        // Store edge metadata for click handling
        edgeMetadata.set(edgeId, {
          edgeId,
          sourceId: childId,
          targetId: nodeId,
          sourceText: childNode?.text || childNode?.prompt || '',
          targetText: node.text || node.prompt || '',
          sourceType: getNodeClassification(childNode || node),
          targetType: getNodeClassification(node),
          coherenceScore: coherenceStrength
        });

        flowEdges.push({
          id: edgeId,
          source: nodeId,
          target: childId,
          type: 'smoothstep',
          animated: false,
          style: { stroke: edgeColor, strokeWidth, cursor: 'pointer' },
          markerEnd: { type: MarkerType.ArrowClosed, color: edgeColor },
        });
      });
      return yPos;
    };

    rootIds.forEach(rootId => {
      layoutNode(rootId, 0);
      currentY += Y_SPACING;
    });
    return { nodes: flowNodes, edges: flowEdges, edgeMetadata };
  }, [activeNodeId, onNodeHover, onNodeContentClick]);

  useEffect(() => {
    if (analysisState) {
        // Use AnalysisState (direct mapping)
        const flowNodes: Node[] = [];
        const flowEdges: Edge[] = [];
        const edgeMetadata = new Map<string, EdgeClickData>();

        Object.values(analysisState.nodes).forEach(node => {
          const nodeText = node.content || node.summary || 'Untitled Node';
          const strengthScore = getStrengthScore(nodeText, node.classification, `analysis-${node.id}-${nodeText.slice(0, 50)}`);

          flowNodes.push({
            id: node.id,
            type: 'argument',
            position: { x: node.x, y: node.y },
            selected: node.id === activeNodeId,
            data: {
              label: node.id,
              classification: node.classification,
              summary: nodeText,
              confidence: 1.0,
              strengthScore,
              onHover: (id: string | null) => onNodeHover?.(id ? node.id : null),
              onNodeClick: (id: string) => {
                onNodeContentClick?.({
                  nodeId: id,
                  nodeText,
                  nodeType: node.classification
                });
              },
            },
          });
          node.childIds.forEach(childId => {
            // Note: In connections, sourceId is child and targetId is parent
            const connection = analysisState.connections.find(
              c => c.sourceId === childId && c.targetId === node.id
            );
            const childNode = analysisState.nodes[childId];
            const relationType = connection?.relationType || 'supports';
            const coherenceStrength = connection?.coherenceStrength ?? 0.5;
            const edgeColor = getCoherenceColor(coherenceStrength);
            const strokeWidth = 2 + coherenceStrength * 2;
            const edgeId = `e-${node.id}-${childId}`;

            // Store edge metadata for click handling
            edgeMetadata.set(edgeId, {
              edgeId,
              sourceId: childId,
              targetId: node.id,
              sourceText: childNode?.content || childNode?.summary || '',
              targetText: node.content || node.summary || '',
              sourceType: childNode?.classification || 'discussion',
              targetType: node.classification,
              coherenceScore: coherenceStrength
            });

            flowEdges.push({
              id: edgeId,
              source: node.id,
              target: childId,
              type: 'smoothstep',
              animated: false,
              label: relationType !== 'supports' ? relationType : undefined,
              style: { stroke: edgeColor, strokeWidth, cursor: 'pointer' },
              markerEnd: { type: MarkerType.ArrowClosed, color: edgeColor },
            });
          });
        });
        edgeMetadataRef.current = edgeMetadata;
        setNodes(flowNodes);
        setEdges(flowEdges);
    } else if (graph) {
        // Use legacy graph
        const { nodes: layoutNodes, edges: layoutEdges, edgeMetadata } = calculateLayout(graph);
        edgeMetadataRef.current = edgeMetadata;
        setNodes(layoutNodes);
        setEdges(layoutEdges);
    } else {
        edgeMetadataRef.current = new Map();
        setNodes([]);
        setEdges([]);
    }
  }, [analysisState, graph, activeNodeId, calculateLayout, onNodeHover, onNodeContentClick, setNodes, setEdges]);

  const onNodeClick = useCallback((event: React.MouseEvent, node: Node) => {
    onNodeSelect(node.id);
  }, [onNodeSelect]);

  // Handle edge click to show suggestion panel
  const handleEdgeClick: EdgeMouseHandler = useCallback((event, edge) => {
    if (!onEdgeClick) return;

    const metadata = edgeMetadataRef.current.get(edge.id);
    if (metadata) {
      onEdgeClick(metadata);
    }
  }, [onEdgeClick]);

  return (
    <div className={`h-full w-full bg-gray-50 ${className}`}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={onNodeClick}
        onEdgeClick={handleEdgeClick}
        nodeTypes={nodeTypes}
        fitView
        attributionPosition="bottom-right"
        minZoom={0.1}
        maxZoom={1.5}
        defaultEdgeOptions={{
          type: 'smoothstep',
        }}
      >
        <Controls />
        <Background gap={12} size={1} />
        <MiniMap
          nodeStrokeColor="#e5e7eb"
          nodeColor="#f3f4f6"
          maskColor="rgba(243, 244, 246, 0.7)"
        />
      </ReactFlow>
    </div>
  );
}
