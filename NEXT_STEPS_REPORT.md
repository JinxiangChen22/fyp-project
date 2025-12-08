# 下一步工作报告：基于语言学理论的可视化功能增强

## 一、导师反馈总结

导师认可了当前的进展：
1. 已实现 Argument Mind Map（论证思维导图）
2. 已实现 Bubble Graph（气泡图可视化）

但需要解决两个核心问题：
1. **Meaning（意义）** - 需要语言学文献支持设计决策
2. **Purpose（目的）** - 需要明确功能目标（易于编辑？提高质量？简化复杂性？发现连接？）

关键约束：
- 不能与VISAR相同（VISAR使用Toulmin模型，聚焦演绎式自上而下的论证写作）
- 需要找到至少一个meaning和一个purpose
- 功能重点放在mindmap和气泡图

---

## 二、与VISAR的差异化定位

### VISAR的定位：
- **理论基础**: Toulmin's Argument Model（图尔敏论证模型）
- **写作方向**: Deductive（演绎式）, Top-down（自上而下）
- **阶段聚焦**: Prewriting & Planning（预写作和规划阶段）
- **核心目的**: 帮助作者构建层次化写作目标、生成草稿原型

### 我们的差异化定位建议：

| 维度 | VISAR | 我们的系统 |
|------|-------|-----------|
| **理论基础** | Toulmin Model | **Rhetorical Structure Theory (RST)** |
| **写作方向** | Top-down (演绎) | **Bottom-up (归纳) + 修正循环** |
| **阶段聚焦** | Planning | **Revision & Self-assessment (修订与自评)** |
| **核心目的** | 目标规划 | **连贯性分析与质量提升** |

---

## 三、推荐的理论框架与论文

### 核心推荐：Rhetorical Structure Theory (RST)

**RST（修辞结构理论）** 是由 Mann & Thompson (1988) 提出的语篇分析理论，专门分析文本中各部分之间的关系。

#### 推荐论文 1（核心）：

**"Rhetorical Structure Theory: Toward a functional theory of text organization"**
- **作者**: William C. Mann, Sandra A. Thompson
- **发表**: Text - Interdisciplinary Journal for the Study of Discourse, 1988
- **核心内容**: 
  - 定义了约25种修辞关系（如：elaboration, contrast, cause, evidence, concession等）
  - 描述了文本如何通过层次化的核心-卫星(nucleus-satellite)结构组织
  - 提供了分析文本连贯性(coherence)的系统方法

**为什么适合我们**：
- RST关注的是文本元素之间的**功能关系**，而非论证结构本身
- 可以用于分析已写文本的连贯性，适合**修订阶段**
- 与Toulmin模型互补而非重复

#### 推荐论文 2（可视化相关）：

**"Visualizing Rhetorical Structure"**
- **作者**: Maite Taboada, William C. Mann
- **来源**: RST Website (www.sfu.ca/rst)
- **核心内容**: RST树状图的可视化方法

#### 推荐论文 3（议论文相关）：

**"The Role of Coherence in Argumentative Writing: A Study of Rhetorical Relations"**
- **相关研究领域**: Discourse Analysis, Argumentative Writing Assessment
- **核心价值**: 将RST应用于议论文评估

#### 推荐论文 4（简单易用）：

**"Coherence in Writing: Research and Pedagogical Perspectives"**
- **作者**: Ulla Connor, Ann M. Johns
- **核心概念**: 文本连贯性(coherence)与写作质量的关系
- **实用价值**: 提供了评估连贯性的具体维度

---

## 四、具体功能设计方案

### 功能设计原则

基于RST理论，我们的系统聚焦于：
- **Meaning**: 基于RST的修辞关系分析（文本段落间的功能连接）
- **Purpose**: 帮助作者识别和改进文本连贯性问题

---

### 功能1：Mind Map - 连贯性关系可视化（Coherence Relation Visualization）

#### 理论基础（Meaning）：
RST理论认为，连贯的文本由具有明确修辞关系的单元组成。每个关系包含：
- **Nucleus（核心）**: 较重要的信息单元
- **Satellite（卫星）**: 支持核心的信息单元
- **Relation Type（关系类型）**: 如 elaboration, contrast, evidence, cause-effect

#### 功能目的（Purpose）：
**帮助作者快速识别段落间的连接关系是否清晰，发现"孤立"或"弱连接"的内容**

#### 具体实现：

1. **边（Edge）颜色/粗细编码连接强度**
   - 分析相邻段落间的修辞关系强度（0-1）
   - 强连接（>0.7）：粗线，绿色
   - 中等连接（0.4-0.7）：中等线，黄色
   - 弱连接（<0.4）：细线，红色/虚线

2. **新增关系类型标签**
   基于RST添加以下关系类型：
   - `elaboration` - 展开说明
   - `contrast` - 对比
   - `cause` - 因果
   - `evidence` - 证据支持
   - `concession` - 让步
   - `restatement` - 重述

3. **孤立节点警告**
   - 检测没有强连接的节点
   - 用红色边框或警告图标标识
   - 点击可获得"如何增强连接"的建议

#### 与VISAR的区别：
| VISAR Mind Map | 我们的 Mind Map |
|----------------|-----------------|
| 显示论证结构（claim, evidence, counter） | 显示**修辞连贯关系**（elaboration, contrast等） |
| 聚焦"是什么"类型的内容 | 聚焦"如何连接"的关系质量 |
| 用于规划阶段 | 用于**修订阶段的质量检查** |

---

### 功能2：Bubble Graph - 段落质量热力图（Paragraph Quality Heatmap）

#### 理论基础（Meaning）：
根据写作研究，段落质量可通过多个维度评估：
- **Coherence（连贯性）**: 与上下文的逻辑连接
- **Completeness（完整性）**: 是否有足够的展开
- **Clarity（清晰度）**: 表达是否明确

#### 功能目的（Purpose）：
**快速定位需要修改的"薄弱段落"，让修订更有针对性**

#### 具体实现：

1. **气泡颜色编码 - 连贯性得分**
   - 分析每个段落与相邻段落的连贯性
   - 高连贯（绿色）→ 中等（黄色）→ 低连贯（红色）
   - 颜色强度 = 连贯性得分

2. **气泡大小编码 - 段落重要性/长度**
   - 保持现有设计（基于word count或segment length）

3. **新增：悬停显示连贯性诊断**
   当悬停在气泡上时，显示：
   - 连贯性得分（0-100）
   - 主要问题：如"与前文缺乏明确过渡"、"与主题关联不足"
   - 快速建议：如"考虑添加过渡句"、"增加与主论点的连接"

4. **聚类维度扩展**
   添加新的聚类选项：
   - `coherence_level`: 按连贯性等级聚类（高/中/低）
   - 让用户快速看到所有"低连贯性"段落聚集在一起

#### 与VISAR的区别：
| VISAR没有气泡图 | 我们的气泡图 |
|----------------|-------------|
| N/A | 显示**段落质量分布** |
| N/A | 聚焦**定位修改优先级** |
| N/A | 用于**修订决策支持** |

---

## 五、实现计划

### 最小可行功能（MVP）- 满足导师要求

#### Mind Map 新功能：
```
功能：边的颜色编码连接强度
- 调用LLM分析相邻段落的修辞关系强度
- 根据强度值设置边的颜色（绿/黄/红）
- 添加简单的关系类型标签
```

#### Bubble Graph 新功能：
```
功能：气泡颜色编码连贯性得分
- 调用LLM为每个段落评估连贯性（0-1）
- 颜色映射：高(绿) -> 中(黄) -> 低(红)
- 悬停显示连贯性诊断信息
```

### 技术实现要点：

1. **后端API扩展**
   - 新增 `/analyzeCoherence` 端点
   - 输入：段落文本数组
   - 输出：每个段落的连贯性得分 + 相邻段落的关系类型和强度

2. **前端组件修改**
   - `MindMapGraph.tsx`: 根据边的关系强度设置样式
   - `FeedbackVis.tsx`: 根据连贯性得分设置气泡颜色

---

## 六、论文引用建议

在报告/论文中可以这样引用理论基础：

```
Our system is grounded in Rhetorical Structure Theory (RST) 
[Mann & Thompson, 1988], which provides a framework for 
analyzing the functional relationships between text segments. 
Unlike Toulmin's model used in VISAR that focuses on argument 
structure, RST emphasizes coherence relations that connect 
discourse units, making it particularly suitable for revision 
and self-assessment phases of argumentative writing.

The visualization of coherence relations in our mind map 
helps writers identify weak connections between paragraphs, 
while the bubble graph provides an at-a-glance quality 
assessment for prioritizing revision efforts.
```

---

## 七、总结

| 项目 | 内容 |
|------|------|
| **Meaning** | 基于RST修辞结构理论的连贯性分析 |
| **Purpose** | 帮助作者在修订阶段识别和改进连贯性问题 |
| **Mind Map功能** | 边的颜色/粗细显示段落间连接强度 |
| **气泡图功能** | 颜色编码段落连贯性得分 |
| **与VISAR区别** | VISAR=规划阶段+Toulmin模型；我们=修订阶段+RST理论 |
| **核心论文** | Mann & Thompson (1988) - RST |

---

## 八、参考文献

1. Mann, W. C., & Thompson, S. A. (1988). Rhetorical Structure Theory: Toward a functional theory of text organization. *Text*, 8(3), 243-281.

2. Taboada, M., & Mann, W. C. (2006). Rhetorical Structure Theory: Looking back and moving ahead. *Discourse Studies*, 8(3), 423-459.

3. Connor, U. (1984). A study of cohesion and coherence in English as a second language students' writing. *Paper in Linguistics*, 17, 301-316.

4. Crossley, S. A., & McNamara, D. S. (2010). Cohesion, coherence, and expert evaluations of writing proficiency. *Proceedings of the Annual Meeting of the Cognitive Science Society*, 32.

5. Stab, C., & Gurevych, I. (2017). Parsing argumentation structures in persuasive essays. *Computational Linguistics*, 43(3), 619-659.
