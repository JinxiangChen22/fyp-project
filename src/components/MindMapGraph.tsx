"use client";

import React, { useEffect, useCallback, useMemo } from 'react';
import ReactFlow, {
  Node,
  Edge,
  Controls,
  Background,
  MiniMap,
  useNodesState,
  useEdgesState,
  ConnectionLineType,
  MarkerType,
  NodeTypes,
} from 'reactflow';
import 'reactflow/dist/style.css';

import { ClassificationType } from '@/lib/argumentAnalyzer';
import { ArgumentClassification } from '@/lib/argumentTypes';
import { DependencyGraph, DependencyNode } from '@/lib/types';
import ArgumentNode from './mindmap/ArgumentNode';

interface MindMapGraphProps {
  graph: DependencyGraph;
  activeNodeId: string | null;
  onNodeSelect: (nodeId: string | null) => void;
  onNodeHover?: (nodeId: string | null) => void;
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
const Y_SPACING = 200; // Balanced spacing for wider nodes

// Mapping helper (duplicated from WorkspacePage to ensure independence)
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
  
  // Check direct map
  if (LABEL_TO_CLASSIFICATION_MAP[normalized]) {
    return LABEL_TO_CLASSIFICATION_MAP[normalized];
  }
  
  // Heuristics
  if (normalized.includes('evidence') || normalized.includes('support')) return 'supporting_evidence';
  if (normalized.includes('counter')) return 'counter_argument';
  if (normalized.includes('topic') || normalized.includes('thesis')) return 'main_argument';
  
  return 'discussion';
}

/**
 * Heuristic function to restructure flat graphs into deeper trees.
 * This moves "Supporting Evidence" and "Discussion" nodes to be children
 * of the preceding "Key Point" or "Counter Argument".
 */
function restructureGraph(originalGraph: DependencyGraph): DependencyGraph {
  if (!originalGraph || Object.keys(originalGraph).length === 0) return originalGraph;

  // Deep clone to avoid mutation
  const graph: DependencyGraph = JSON.parse(JSON.stringify(originalGraph));
  
  // Identify root(s)
  const allIds = new Set(Object.keys(graph));
  const childIds = new Set<string>();
  Object.values(graph).forEach(node => {
    node.children.forEach(childId => childIds.add(childId));
  });
  const rootIds = Array.from(allIds).filter(id => !childIds.has(id));
  
  if (rootIds.length === 0 && allIds.size > 0) rootIds.push(Array.from(allIds)[0]);

  rootIds.forEach(rootId => {
    const root = graph[rootId];
    if (!root || !root.children || root.children.length === 0) return;

    const newChildren: string[] = [];
    let currentParentId: string | null = null; // Currently active L1 node (Key Point / Counter Arg)

    // Iterate through children in order
    for (const childId of root.children) {
      const child = graph[childId];
      if (!child) continue;

      const classification = getNodeClassification(child);

      // Rule 1: Key Points and Counter Arguments start a new "Section" (L1)
      if (classification === 'key_point' || classification === 'counter_argument') {
        currentParentId = childId;
        newChildren.push(childId);
      } 
      // Rule 2: Evidence, Discussion, Counter Evidence attach to current L1 parent
      else if (['supporting_evidence', 'counter_evidence', 'discussion', 'draft'].includes(classification)) {
        if (currentParentId) {
          // Reparent this child
          const parentNode = graph[currentParentId];
          if (parentNode) {
             // Add to new parent's children if not already there
             if (!parentNode.children.includes(childId)) {
               parentNode.children.push(childId);
             }
             // Update child's parent pointer
             child.parent = currentParentId;
          } else {
             // Fallback if parent not found (shouldn't happen)
             newChildren.push(childId);
          }
        } else {
          // No active parent found (e.g. at start of text), keep at root
          newChildren.push(childId);
        }
      } 
      // Rule 3: Main Argument (nested?) or unknown, keep at root
      else {
        newChildren.push(childId);
      }
    }

    // Update root's children list
    root.children = newChildren;
  });

  return graph;
}

export default function MindMapGraph({
  graph,
  activeNodeId,
  onNodeSelect,
  onNodeHover,
  className = ""
}: MindMapGraphProps) {
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);

  // Calculate layout using a horizontal tree algorithm
  const calculateLayout = useCallback((inputGraph: DependencyGraph) => {
    if (!inputGraph || Object.keys(inputGraph).length === 0) {
      return { nodes: [], edges: [] };
    }

    // Apply heuristic restructuring
    const currentGraph = restructureGraph(inputGraph);

    const flowNodes: Node[] = [];
    const flowEdges: Edge[] = [];
    
    // Find roots (after restructuring)
    const allIds = new Set(Object.keys(currentGraph));
    const childIds = new Set<string>();
    Object.values(currentGraph).forEach(node => {
      node.children.forEach(childId => childIds.add(childId));
    });
    
    // Nodes that are not children of anyone are roots
    const rootIds = Array.from(allIds).filter(id => !childIds.has(id));
    
    // If no explicit roots found (circular?), pick the first one
    if (rootIds.length === 0 && allIds.size > 0) {
      rootIds.push(Array.from(allIds)[0]);
    }

    // Track Y positions
    let currentY = 0;
    const visited = new Set<string>();

    // Recursive layout function (DFS)
    const layoutNode = (nodeId: string, depth: number): number => {
      if (visited.has(nodeId)) return currentY; // Handle cycles
      visited.add(nodeId);

      const node = currentGraph[nodeId];
      if (!node) return currentY;

      const children = node.children || [];
      
      // Calculate Y position
      let yPos = 0;
      
      if (children.length === 0) {
        // Leaf node
        yPos = currentY;
        currentY += Y_SPACING;
      } else {
        // Parent node: centered relative to children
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

      // Create Flow Node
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

      // Create Edges
      children.forEach(childId => {
        flowEdges.push({
          id: `e-${nodeId}-${childId}`,
          source: nodeId,
          target: childId,
          type: 'smoothstep',
          animated: false,
          style: { stroke: '#9ca3af', strokeWidth: 2 },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: '#9ca3af',
          },
        });
      });

      return yPos;
    };

    // Layout each root tree
    rootIds.forEach(rootId => {
      layoutNode(rootId, 0);
      currentY += Y_SPACING; // Space between trees
    });

    return { nodes: flowNodes, edges: flowEdges };
  }, [activeNodeId, onNodeHover]);

  // Update graph when graph data or active node changes
  useEffect(() => {
    const { nodes: layoutNodes, edges: layoutEdges } = calculateLayout(graph);
    setNodes(layoutNodes);
    setEdges(layoutEdges);
  }, [graph, calculateLayout, setNodes, setEdges, activeNodeId]);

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
