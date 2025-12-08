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
} from 'reactflow';
import 'reactflow/dist/style.css';

import { AnalysisState, ClassificationType } from '@/lib/argumentAnalyzer';
import { DependencyGraph, DependencyNode } from '@/lib/types'; // Import for legacy support
import ArgumentNode from './mindmap/ArgumentNode';

interface MindMapGraphProps {
  analysisState?: AnalysisState | null; // Optional
  graph?: DependencyGraph; // Optional for legacy support
  activeNodeId: string | null;
  onNodeSelect: (nodeId: string | null) => void;
  onNodeHover?: (nodeId: string | null) => void;
  className?: string;
}

// Custom Node Types
const nodeTypes: NodeTypes = {
  argument: ArgumentNode,
};

// ... Helper functions for legacy graph ...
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
  className = ""
}: MindMapGraphProps) {
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);

  const calculateLayout = useCallback((inputGraph: DependencyGraph) => {
    if (!inputGraph || Object.keys(inputGraph).length === 0) return { nodes: [], edges: [] };
    const currentGraph = restructureGraph(inputGraph);
    const flowNodes: Node[] = [];
    const flowEdges: Edge[] = [];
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
      flowNodes.push({
        id: nodeId,
        type: 'argument',
        position: { x: depth * X_SPACING, y: yPos },
        selected: nodeId === activeNodeId,
        data: {
          label: nodeId,
          classification: getNodeClassification(node),
          summary: node.text || node.prompt || 'Untitled Node',
          confidence: 1.0, 
          onHover: (id: string | null) => onNodeHover?.(id ? nodeId : null),
        },
      });
      children.forEach(childId => {
        flowEdges.push({
          id: `e-${nodeId}-${childId}`,
          source: nodeId,
          target: childId,
          type: 'smoothstep',
          animated: false,
          style: { stroke: '#9ca3af', strokeWidth: 2 },
          markerEnd: { type: MarkerType.ArrowClosed, color: '#9ca3af' },
        });
      });
      return yPos;
    };

    rootIds.forEach(rootId => {
      layoutNode(rootId, 0);
      currentY += Y_SPACING;
    });
    return { nodes: flowNodes, edges: flowEdges };
  }, [activeNodeId, onNodeHover]);

  useEffect(() => {
    if (analysisState) {
        // Use AnalysisState (direct mapping)
        const flowNodes: Node[] = [];
        const flowEdges: Edge[] = [];
        Object.values(analysisState.nodes).forEach(node => {
          flowNodes.push({
            id: node.id,
            type: 'argument',
            position: { x: node.x, y: node.y },
            selected: node.id === activeNodeId,
            data: {
              label: node.id,
              classification: node.classification,
              summary: node.summary || node.content || 'Untitled Node',
              confidence: 1.0, 
              onHover: (id: string | null) => onNodeHover?.(id ? node.id : null),
            },
          });
          node.childIds.forEach(childId => {
            const connection = analysisState.connections.find(
              c => c.sourceId === node.id && c.targetId === childId
            );
            const relationType = connection?.relationType || 'supports';
            flowEdges.push({
              id: `e-${node.id}-${childId}`,
              source: node.id,
              target: childId,
              type: 'smoothstep',
              animated: false,
              label: relationType !== 'supports' ? relationType : undefined,
              style: { stroke: '#9ca3af', strokeWidth: 2 },
              markerEnd: { type: MarkerType.ArrowClosed, color: '#9ca3af' },
            });
          });
        });
        setNodes(flowNodes);
        setEdges(flowEdges);
    } else if (graph) {
        // Use legacy graph
        const { nodes: layoutNodes, edges: layoutEdges } = calculateLayout(graph);
        setNodes(layoutNodes);
        setEdges(layoutEdges);
    } else {
        setNodes([]);
        setEdges([]);
    }
  }, [analysisState, graph, activeNodeId, calculateLayout, onNodeHover, setNodes, setEdges]);

  const onNodeClick = useCallback((event: React.MouseEvent, node: Node) => {
    onNodeSelect(node.id);
  }, [onNodeSelect]);

  return (
    <div className={`h-full w-full bg-gray-50 ${className}`}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeClick={onNodeClick}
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
