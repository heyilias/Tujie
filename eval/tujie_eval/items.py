"""The dataset's content: what each crop says and what a good explanation of it looks like.

Written for graduate students reading papers. Numbers in tables and charts are synthetic (made up
for the eval) and are attached to generic method names, never to real published models.

`expected` is the visual type a careful TA would pick with the types TuJie has; `also` lists the
types that are a defensible second choice. `terms` are the concepts a good explanation names
(each a list of synonyms, Chinese included where the answer may be in Chinese).

`figure` (the tour drawn on the selection's own picture: labels and callouts on it) is acceptable
wherever ingest reads the crop as a figure region on purpose:
- Tables: with `features.table_tour` (on in agent/config.yaml), a table screenshot is made a
  figure region (`tables_as_figures` / `_table_picture` in
  agent/src/tujie_agent/pipeline/steps/ingest.py), because OCR mangles a table's maths and drops
  cells; the filler reads the cells from the picture. `table` stays the expected type (it is what
  pasted table text gets), `figure` is the screenshot route.
- Charts, and posts whose picture is a chart: a figure region is routed straight to `figure`
  (route.py: "a figure is explained on the figure"), with the text card only as the fallback.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from tujie_eval import render
from tujie_eval.render import Chart, Rendered

T = list[list[str]]


@dataclass(frozen=True)
class ItemSpec:
    id: str
    kind: str
    topic: str
    expected: str
    also: list[str]
    language: str
    terms: T
    make: Callable[[], Rendered]
    ocr_scored: bool = True
    notes: str = ""
    render_info: dict[str, Any] = field(default_factory=dict)


def n(text: str) -> tuple[str, str]:
    return (text, "n")


def sub(text: str) -> tuple[str, str]:
    return (text, "sub")


def sup(text: str) -> tuple[str, str]:
    return (text, "sup")


ITEMS: list[ItemSpec] = []


def item(
    id: str,
    kind: str,
    topic: str,
    expected: str,
    also: list[str],
    terms: T,
    make: Callable[[], Rendered],
    *,
    language: str = "en",
    ocr_scored: bool = True,
    notes: str = "",
) -> None:
    ITEMS.append(
        ItemSpec(id, kind, topic, expected, also, language, terms, make, ocr_scored, notes)
    )


# ============================================================== paragraphs: processes

item(
    "para-backprop",
    "paragraph",
    "process",
    "flow",
    ["stepper"],
    [
        ["forward pass"],
        ["activation"],
        ["loss"],
        ["chain rule"],
        ["backward pass", "backpropagat"],
        ["gradient"],
        ["update", "optimizer", "SGD"],
    ],
    lambda: render.paragraph(
        "Backpropagation computes all gradients of a network in two passes. In the forward pass, "
        "each layer is evaluated in turn and its activations are cached. The loss is then "
        "computed by comparing the output with the target. In the backward pass, the chain rule "
        "is applied layer by layer, starting from the loss: each layer receives the gradient of "
        "the loss with respect to its output and turns it into gradients for its weights and its "
        "inputs. Finally, an optimizer such as SGD uses these gradients to update the weights.",
        heading="2.1 Training by backpropagation",
    ),
)

item(
    "para-pcr",
    "paragraph",
    "process",
    "flow",
    ["stepper", "timeline"],
    [
        ["denaturation", "denature"],
        ["annealing", "anneal"],
        ["extension", "elongation"],
        ["primer"],
        ["polymerase", "Taq"],
        ["exponential", "doubles", "doubling"],
    ],
    lambda: render.paragraph(
        "Each cycle of the polymerase chain reaction (PCR) has three steps. During denaturation, "
        "the reaction is heated to about 95 °C so that the double-stranded DNA template separates "
        "into single strands. During annealing, the temperature is lowered to 50–65 °C and short "
        "primers bind to complementary sequences that flank the target region. During extension, "
        "at 72 °C, Taq polymerase adds nucleotides to the primers and synthesises new strands. "
        "Because every new strand serves as a template in the next cycle, the target doubles each "
        "cycle, and 30 cycles yield an exponential amplification.",
        face="times",
    ),
)

item(
    "para-crispr",
    "paragraph",
    "process",
    "flow",
    ["concept_map"],
    [
        ["guide RNA", "gRNA", "sgRNA"],
        ["PAM"],
        ["Cas9"],
        ["double-strand break", "DSB"],
        ["NHEJ", "non-homologous end joining"],
        ["HDR", "homology-directed repair"],
    ],
    lambda: render.paragraph(
        "Genome editing with CRISPR–Cas9 starts when a single guide RNA (sgRNA) loads into the "
        "Cas9 protein. The complex scans the genome for a short protospacer adjacent motif (PAM); "
        "once it finds one, Cas9 unwinds the neighbouring DNA and checks whether it pairs with the "
        "20-nucleotide spacer of the guide. A match activates two nuclease domains, which cut both "
        "strands and leave a double-strand break three bases upstream of the PAM. The cell then "
        "repairs the break, either by error-prone non-homologous end joining (NHEJ), which often "
        "disrupts the gene, or by homology-directed repair (HDR) from a supplied donor template.",
        heading="Mechanism of Cas9 targeting",
    ),
)

item(
    "para-mapreduce",
    "paragraph",
    "process",
    "flow",
    ["stepper"],
    [
        ["map"],
        ["shuffle"],
        ["reduce"],
        ["key-value", "key/value", "key value"],
        ["parallel", "workers"],
    ],
    lambda: render.paragraph(
        "A MapReduce job runs in three phases. First, the input is split into chunks and each map "
        "worker applies the user's map function to its chunk, emitting intermediate key/value "
        "pairs. Next, in the shuffle phase, the framework sorts these pairs and routes all values "
        "with the same key to the same reduce worker. Finally, each reduce worker merges the "
        "values of every key it owns and writes the result to the distributed file system. "
        "Because map and reduce tasks are independent, they run in parallel on thousands of "
        "machines, and a failed task is simply re-executed.",
        face="times",
        size=20,
    ),
)

item(
    "para-rag",
    "paragraph",
    "process",
    "flow",
    ["concept_map"],
    [
        ["embedding", "embed"],
        ["retriev"],
        ["vector index", "vector database", "nearest neighbo"],
        ["prompt", "context"],
        ["generat"],
        ["hallucinat", "grounded"],
    ],
    lambda: render.paragraph(
        "Retrieval-augmented generation (RAG) answers a question in four stages. The question is "
        "first encoded into an embedding by the same encoder that indexed the corpus. The system "
        "then retrieves the k nearest passages from a vector index. These passages are inserted "
        "into the prompt as context, ahead of the question. Finally, the language model generates "
        "an answer conditioned on that context, which reduces hallucination because the answer "
        "can cite the retrieved text.",
        heading="3 Method",
        face="sans",
        size=18,
    ),
)

item(
    "para-diffusion",
    "paragraph",
    "process",
    "flow",
    ["stepper", "concept_map"],
    [
        ["forward process", "forward diffusion"],
        ["Gaussian noise", "noise"],
        ["denois"],
        ["reverse process", "reverse"],
        ["sampling", "sample"],
        ["predict the noise", "noise prediction", "ε"],
    ],
    lambda: render.paragraph(
        "A denoising diffusion model is trained by corrupting data on purpose. The forward process "
        "adds a small amount of Gaussian noise to an image at each of T steps, until after step T "
        "nothing but noise remains. A neural network is then trained to predict the noise that "
        "was added at a randomly chosen step. To generate a new image, sampling runs the reverse "
        "process: it starts from pure noise and repeatedly subtracts the predicted noise, one step "
        "at a time, until a clean image emerges.",
    ),
)

item(
    "para-photosynthesis-zh",
    "paragraph",
    "process",
    "flow",
    ["concept_map"],
    [
        ["光反应", "light reaction", "light-dependent"],
        ["ATP"],
        ["NADPH"],
        ["卡尔文循环", "Calvin cycle", "暗反应"],
        ["二氧化碳", "CO2", "carbon dioxide"],
        ["氧气", "oxygen"],
    ],
    lambda: render.paragraph(
        "光合作用分为两个阶段。在光反应阶段，类囊体膜上的叶绿素吸收光能，水被分解并释放出氧气，"
        "同时生成 ATP 和 NADPH。在暗反应阶段，也就是卡尔文循环中，叶绿体基质利用光反应产生的 ATP "
        "和 NADPH，把二氧化碳固定并还原成糖类。两个阶段紧密相连：光反应提供能量和还原力，暗反应"
        "则把这些能量储存在有机物中。",
        heading="2.3 光合作用的过程",
    ),
    language="zh",
)

item(
    "para-transformer-zh",
    "paragraph",
    "process",
    "flow",
    ["concept_map"],
    [
        ["嵌入", "embedding"],
        ["位置编码", "positional encoding"],
        ["自注意力", "self-attention"],
        ["残差", "residual"],
        ["层归一化", "layer norm"],
        ["前馈", "feed-forward", "FFN"],
    ],
    lambda: render.paragraph(
        "Transformer 编码器的每一层按固定顺序处理输入。输入的词元首先经过嵌入层，并加上位置编码，"
        "使模型知道每个词的位置。接着，多头自注意力层让每个位置与序列中所有位置交换信息。然后，"
        "残差连接把注意力的输出与输入相加，再做层归一化。最后，每个位置分别通过一个两层的前馈网络，"
        "同样接残差连接和层归一化，得到这一层的输出。",
    ),
    language="zh",
)

item(
    "para-kmeans",
    "paragraph",
    "algorithm",
    "stepper",
    ["flow"],
    [
        ["centroid", "center"],
        ["assign", "nearest"],
        ["mean", "average"],
        ["converge"],
        ["initializ", "initialis"],
        ["cluster"],
    ],
    lambda: render.paragraph(
        "The k-means algorithm alternates two steps until nothing changes. It begins by "
        "initialising k centroids, for example by picking k data points at random. In the "
        "assignment step, every point is assigned to the cluster of its nearest centroid. In the "
        "update step, each centroid is moved to the mean of the points assigned to it. These two "
        "steps repeat until the assignments stop changing, at which point the algorithm has "
        "converged to a local minimum of the within-cluster sum of squares.",
        face="times",
    ),
)

item(
    "para-gradient-descent",
    "paragraph",
    "algorithm",
    "stepper",
    ["flow", "formula"],
    [
        ["learning rate", "step size"],
        ["gradient"],
        ["loss"],
        ["iterat", "repeat"],
        ["minimum", "minimi"],
        ["overshoot", "diverge"],
    ],
    lambda: render.paragraph(
        "Gradient descent minimises a loss function by repeated small steps. At each iteration it "
        "computes the gradient of the loss at the current parameters, which points in the "
        "direction of steepest increase, and moves the parameters a small distance in the "
        "opposite direction. The size of that move is the learning rate. If the learning rate is "
        "too small, progress is slow; if it is too large, the steps overshoot the minimum and the "
        "loss can diverge. The iterations stop when the gradient is close to zero.",
    ),
)

# ============================================================== paragraphs: mechanisms

item(
    "para-lstm",
    "paragraph",
    "mechanism",
    "concept_map",
    ["flow"],
    [
        ["forget gate"],
        ["input gate"],
        ["output gate"],
        ["cell state"],
        ["hidden state"],
        ["vanishing gradient"],
    ],
    lambda: render.paragraph(
        "An LSTM cell controls what it remembers with three gates. The forget gate looks at the "
        "previous hidden state and the current input and decides which parts of the cell state "
        "to erase. The input gate decides which new candidate values are written into the cell "
        "state. The output gate decides which parts of the updated cell state are exposed as the "
        "new hidden state. Because the cell state is updated additively, gradients can flow "
        "across many time steps, which mitigates the vanishing gradient problem of plain RNNs.",
        heading="Long short-term memory",
    ),
)

item(
    "para-enzyme",
    "paragraph",
    "mechanism",
    "concept_map",
    ["flow", "formula"],
    [
        ["substrate"],
        ["enzyme-substrate complex", "ES complex"],
        ["active site"],
        ["Vmax", "maximum rate"],
        ["Km", "Michaelis constant"],
        ["saturat"],
    ],
    lambda: render.paragraph(
        "In the Michaelis–Menten model, an enzyme E binds its substrate S at the active site to "
        "form an enzyme–substrate complex ES, which either falls apart again or converts the "
        "substrate into product P and releases the free enzyme. At low substrate concentration "
        "the rate rises almost linearly with [S]; at high concentration nearly every enzyme is "
        "occupied, the enzyme is saturated, and the rate approaches its maximum Vmax. The "
        "Michaelis constant Km is the substrate concentration at which the rate is half of Vmax.",
        face="times",
    ),
)

item(
    "para-batchnorm",
    "paragraph",
    "mechanism",
    "flow",
    ["concept_map", "stepper", "formula"],
    [
        ["mini-batch", "batch"],
        ["mean"],
        ["variance"],
        ["normaliz", "normalis"],
        ["scale and shift", "γ", "gamma"],
        ["running average", "moving average", "inference"],
    ],
    lambda: render.paragraph(
        "Batch normalization standardises each feature inside the network. During training it "
        "computes the mean and variance of the feature over the current mini-batch, subtracts "
        "the mean and divides by the standard deviation. A learned scale γ and shift β then let "
        "the layer recover any distribution it needs. At inference time there may be no batch, so "
        "the layer uses running averages of the mean and variance collected during training.",
    ),
)

item(
    "para-immune",
    "paragraph",
    "mechanism",
    "concept_map",
    ["flow"],
    [
        ["antigen-presenting cell", "antigen presenting", "APC", "dendritic"],
        ["helper T cell", "CD4"],
        ["B cell"],
        ["antibod"],
        ["cytotoxic T cell", "CD8", "killer T"],
        ["memory cell", "memory"],
    ],
    lambda: render.paragraph(
        "The adaptive immune response is coordinated by helper T cells. Antigen-presenting cells, "
        "such as dendritic cells, engulf a pathogen and display its fragments on MHC molecules. "
        "Helper T cells that recognise a fragment become activated and release cytokines. These "
        "signals activate B cells, which mature into plasma cells that secrete antibodies, and "
        "cytotoxic T cells, which kill infected cells directly. Some activated B and T cells "
        "persist as memory cells, so a second infection is cleared faster.",
        face="times",
    ),
)

item(
    "para-rlhf",
    "paragraph",
    "process",
    "flow",
    ["concept_map", "stepper"],
    [
        ["supervised fine-tuning", "SFT"],
        ["reward model"],
        ["preference", "comparison", "ranking"],
        ["PPO", "reinforcement learning"],
        ["KL"],
        ["policy"],
    ],
    lambda: render.paragraph(
        "Reinforcement learning from human feedback (RLHF) has three stages. A pretrained model is "
        "first adapted by supervised fine-tuning (SFT) on demonstrations written by people. "
        "Annotators then compare pairs of model answers, and a reward model is trained to predict "
        "which answer they prefer. Finally, the SFT model is optimised as a policy with PPO to "
        "maximise the learned reward, while a KL penalty keeps it close to the SFT model so it "
        "does not exploit flaws in the reward model.",
        heading="Background: RLHF",
        face="sans",
        size=18,
    ),
)

item(
    "para-dropout",
    "paragraph",
    "argument",
    "text_card",
    ["concept_map"],
    [
        ["dropout"],
        ["regulariz", "regularis", "overfitting"],
        ["probability"],
        ["ensemble"],
        ["test time", "inference"],
        ["co-adapt"],
    ],
    lambda: render.paragraph(
        "Dropout regularises a network by randomly setting each hidden unit to zero with "
        "probability p during training. Because a unit cannot rely on any particular other unit "
        "being present, units are discouraged from co-adapting and must learn features that are "
        "useful on their own. Training with dropout can be seen as training an exponential "
        "ensemble of thinned networks that share weights; at test time, all units are kept and "
        "activations are scaled so that their expected value matches training.",
    ),
)

item(
    "para-pvalue",
    "paragraph",
    "definition",
    "text_card",
    ["concept_map"],
    [
        ["null hypothesis"],
        ["probability"],
        ["at least as extreme", "as extreme"],
        ["not the probability", "misinterpret", "does not"],
        ["significance", "0.05"],
    ],
    lambda: render.paragraph(
        "A p-value is the probability, computed under the assumption that the null hypothesis is "
        "true, of observing data at least as extreme as the data actually observed. It is not the "
        "probability that the null hypothesis is true, and it says nothing about the size of an "
        "effect. A result with p < 0.05 is conventionally called statistically significant, but "
        "this threshold is arbitrary, and a large sample can make a tiny effect significant.",
        face="times",
    ),
)

# ============================================================== paragraphs: comparisons

item(
    "para-cnn-vs-vit",
    "paragraph",
    "comparison",
    "comparison",
    ["text_card"],
    [
        ["inductive bias"],
        ["locality", "local"],
        ["translation", "equivariance"],
        ["self-attention", "global"],
        ["patch"],
        ["data", "pretraining"],
    ],
    lambda: render.paragraph(
        "Convolutional networks and Vision Transformers differ mainly in their inductive bias. A "
        "CNN builds locality and translation equivariance into every layer, because each filter "
        "sees only a small neighbourhood and is shared across positions. A ViT instead splits the "
        "image into patches and lets self-attention relate every patch to every other from the "
        "first layer, so its receptive field is global. As a result, CNNs learn well from modest "
        "datasets, while ViTs need large-scale pretraining but scale better with data and compute.",
        heading="Related work",
    ),
)

item(
    "para-sgd-vs-adam",
    "paragraph",
    "comparison",
    "comparison",
    ["text_card"],
    [
        ["learning rate"],
        ["momentum"],
        ["adaptive", "per-parameter"],
        ["second moment", "variance"],
        ["generaliz", "generalis"],
        ["tuning", "sensitive"],
    ],
    lambda: render.paragraph(
        "SGD with momentum and Adam make different trade-offs. SGD applies one global learning "
        "rate to every parameter and smooths its steps with momentum; it is sensitive to the "
        "learning-rate schedule but often generalises better on image classification. Adam keeps "
        "per-parameter estimates of the first and second moments of the gradient and divides each "
        "step by the square root of the second moment, so every parameter gets an adaptive step "
        "size. Adam needs less tuning and converges faster on transformers and sparse gradients.",
        face="times",
    ),
)

item(
    "para-l1-vs-l2",
    "paragraph",
    "comparison",
    "comparison",
    ["text_card"],
    [
        ["L1", "lasso"],
        ["L2", "ridge", "weight decay"],
        ["sparse", "sparsity", "zero"],
        ["absolute value"],
        ["squared"],
        ["prior", "Laplace", "Gaussian"],
    ],
    lambda: render.paragraph(
        "L1 and L2 regularisation both penalise large weights, but in different ways. L1 adds the "
        "sum of the absolute values of the weights to the loss; its constant pull towards zero "
        "drives many weights exactly to zero, which yields sparse models and acts as feature "
        "selection. L2 adds the sum of the squared weights; it shrinks all weights smoothly but "
        "rarely makes any of them zero. From a Bayesian view, L1 corresponds to a Laplace prior on "
        "the weights and L2 to a Gaussian prior.",
    ),
)

item(
    "para-bert-vs-gpt",
    "paragraph",
    "comparison",
    "comparison",
    ["text_card"],
    [
        ["encoder"],
        ["decoder"],
        ["bidirectional"],
        ["autoregressive", "left-to-right", "next token"],
        ["masked language model", "masked", "MLM"],
        ["generat"],
    ],
    lambda: render.paragraph(
        "BERT and GPT use the same Transformer blocks for opposite purposes. BERT is an encoder: "
        "it is pretrained as a masked language model, so each token attends to context on both "
        "sides, and its bidirectional representations suit classification and extraction. GPT is "
        "a decoder: it is pretrained autoregressively to predict the next token from the tokens "
        "on its left only, which makes it a natural generator of text.",
        face="sans",
        size=18,
    ),
)

item(
    "para-dna-vs-rna-zh",
    "paragraph",
    "comparison",
    "comparison",
    ["table", "text_card"],
    [
        ["脱氧核糖", "deoxyribose"],
        ["核糖", "ribose"],
        ["胸腺嘧啶", "thymine"],
        ["尿嘧啶", "uracil"],
        ["双链", "double-stranded", "double helix"],
        ["单链", "single-stranded"],
    ],
    lambda: render.paragraph(
        "DNA 和 RNA 都是核酸，但在结构和功能上有明显区别。DNA 的五碳糖是脱氧核糖，RNA 的则是核糖。"
        "DNA 含有胸腺嘧啶（T），而 RNA 用尿嘧啶（U）代替它。DNA 通常是稳定的双链双螺旋，主要负责"
        "长期储存遗传信息；RNA 一般是单链，寿命较短，负责把遗传信息翻译成蛋白质。",
    ),
    language="zh",
)

# ============================================================== paragraphs: history

item(
    "para-dl-history",
    "paragraph",
    "history",
    "timeline",
    ["text_card"],
    [
        ["1958", "perceptron"],
        ["1986", "backpropagation"],
        ["1998", "LeNet"],
        ["2012", "AlexNet"],
        ["2017", "Transformer"],
    ],
    lambda: render.paragraph(
        "Neural networks have been reinvented several times. In 1958, Rosenblatt introduced the "
        "perceptron, a single trainable neuron. In 1986, Rumelhart, Hinton and Williams "
        "popularised backpropagation for training networks with hidden layers. In 1998, LeCun's "
        "LeNet-5 read handwritten digits with a convolutional network. In 2012, AlexNet won the "
        "ImageNet challenge by a wide margin using GPUs, starting the deep learning boom. In 2017, "
        "the Transformer replaced recurrence with attention and became the basis of today's "
        "language models.",
        heading="1 Introduction",
        face="times",
    ),
)

item(
    "para-quantum-history",
    "paragraph",
    "history",
    "timeline",
    ["text_card"],
    [
        ["1981", "Feynman"],
        ["1994", "Shor"],
        ["1996", "Grover"],
        ["2019", "supremacy", "Sycamore"],
        ["qubit"],
    ],
    lambda: render.paragraph(
        "The idea of a quantum computer goes back to 1981, when Richard Feynman argued that "
        "simulating quantum physics efficiently would require a machine that is itself quantum. "
        "In 1994, Peter Shor showed that such a machine could factor large integers in polynomial "
        "time, threatening RSA encryption. In 1996, Lov Grover found a quantum algorithm that "
        "searches an unsorted list quadratically faster than any classical one. In 2019, Google "
        "reported that its 53-qubit Sycamore processor had performed a sampling task beyond the "
        "reach of classical supercomputers, a claim called quantum supremacy.",
    ),
)

item(
    "para-crispr-history",
    "paragraph",
    "history",
    "timeline",
    ["text_card"],
    [
        ["1987"],
        ["2005", "spacer"],
        ["2012", "Doudna", "Charpentier"],
        ["2013", "human cells"],
        ["2020", "Nobel"],
    ],
    lambda: render.paragraph(
        "CRISPR was found long before it was understood. In 1987, Japanese researchers noticed "
        "unusual repeated sequences in the genome of E. coli. In 2005, three groups showed that "
        "the spacers between the repeats match the DNA of viruses, hinting at an immune system "
        "for bacteria. In 2012, Jennifer Doudna and Emmanuelle Charpentier reprogrammed Cas9 to "
        "cut any chosen DNA sequence in a test tube. In 2013, several labs used it to edit genes "
        "in human cells, and in 2020 Doudna and Charpentier received the Nobel Prize in Chemistry.",
        face="times",
    ),
)

item(
    "para-llm-history-zh",
    "paragraph",
    "history",
    "timeline",
    ["text_card"],
    [
        ["2013", "word2vec"],
        ["2017", "Transformer"],
        ["2018", "BERT"],
        ["2020", "GPT-3"],
        ["2022", "ChatGPT"],
    ],
    lambda: render.paragraph(
        "大语言模型的发展大致经历了几个阶段。2013 年，word2vec 让词语第一次有了实用的向量表示。"
        "2017 年，Transformer 架构提出，完全依靠注意力机制处理序列。2018 年，BERT 和 GPT 证明了"
        "先预训练、再微调的路线行之有效。2020 年，拥有 1750 亿参数的 GPT-3 展示了少样本学习能力。"
        "2022 年底，ChatGPT 发布，大语言模型开始被大众广泛使用。",
        heading="1 引言",
    ),
    language="zh",
)

# ============================================================== equations

item(
    "eq-bayes",
    "equation",
    "formula",
    "formula",
    ["text_card"],
    [["posterior"], ["likelihood"], ["prior"], ["evidence", "marginal", "normaliz"]],
    lambda: render.equation(
        [[n("P(A | B) = P(B | A) · P(A) / P(B)")]],
        where="where P(A) is the prior, P(B | A) the likelihood, P(B) the evidence, and "
        "P(A | B) the posterior probability of A after observing B.",
        label="(1)",
    ),
)

item(
    "eq-softmax",
    "equation",
    "formula",
    "formula",
    ["text_card"],
    [
        ["exponential", "exp"],
        ["normaliz", "sum to one", "sums to 1", "probabilit"],
        ["logit"],
        ["temperature", "largest", "max"],
    ],
    lambda: render.equation(
        [
            [
                n("softmax(z)"),
                sub("i"),
                n(" = exp(z"),
                sub("i"),
                n(") / Σ"),
                sub("j"),
                n(" exp(z"),
                sub("j"),
                n(")"),
            ]
        ],
        where="where z is the vector of logits; the outputs are positive and sum to one.",
        label="(2)",
    ),
)

item(
    "eq-attention",
    "equation",
    "formula",
    "formula",
    ["flow", "text_card"],
    [
        ["query"],
        ["key"],
        ["value"],
        ["scal", "√d", "square root"],
        ["softmax"],
        ["dot product", "QKᵀ", "similarity"],
    ],
    lambda: render.equation(
        [[n("Attention(Q, K, V) = softmax(QK"), sup("T"), n(" / √d"), sub("k"), n(") V")]],
        where="where Q, K and V are the query, key and value matrices; the scores are scaled by "
        "the square root of the key dimension.",
        label="(1)",
    ),
)

item(
    "eq-cross-entropy",
    "equation",
    "formula",
    "formula",
    ["text_card"],
    [
        ["cross-entropy", "cross entropy"],
        ["log"],
        ["one-hot", "true label", "target"],
        ["predicted probabilit", "prediction"],
        ["loss"],
    ],
    lambda: render.equation(
        [[n("L = − Σ"), sub("c"), n(" y"), sub("c"), n(" log p"), sub("c")]],
        where="where y is the one-hot target and p the predicted class probabilities; the "
        "cross-entropy loss is minimised when p puts all its mass on the true class.",
    ),
)

item(
    "eq-adam",
    "equation",
    "formula",
    "formula",
    ["stepper", "text_card"],
    [
        ["first moment", "momentum", "mean"],
        ["second moment", "variance"],
        ["bias correction", "m̂"],
        ["learning rate", "α"],
        ["ε", "epsilon"],
    ],
    lambda: render.equation(
        [
            [
                n("m"),
                sub("t"),
                n(" = β"),
                sub("1"),
                n(" m"),
                sub("t−1"),
                n(" + (1 − β"),
                sub("1"),
                n(") g"),
                sub("t"),
            ],
            [
                n("v"),
                sub("t"),
                n(" = β"),
                sub("2"),
                n(" v"),
                sub("t−1"),
                n(" + (1 − β"),
                sub("2"),
                n(") g"),
                sub("t"),
                sup("2"),
            ],
            [
                n("θ"),
                sub("t"),
                n(" = θ"),
                sub("t−1"),
                n(" − α · m̂"),
                sub("t"),
                n(" / (√v̂"),
                sub("t"),
                n(" + ε)"),
            ],
        ],
        where="where g is the gradient at step t, and m̂ and v̂ are the bias-corrected moments.",
    ),
)

item(
    "eq-kl",
    "equation",
    "formula",
    "formula",
    ["text_card"],
    [
        ["divergence", "KL"],
        ["distribution"],
        ["not symmetric", "asymmetric"],
        ["log"],
        ["zero", "non-negative", "≥ 0"],
    ],
    lambda: render.equation(
        [[n("D"), sub("KL"), n("(P ‖ Q) = Σ"), sub("x"), n(" P(x) log ( P(x) / Q(x) )")]],
        where="The KL divergence is non-negative, equals zero only when P = Q, and is not "
        "symmetric in P and Q.",
        label="(4)",
    ),
)

item(
    "eq-michaelis",
    "equation",
    "formula",
    "formula",
    ["text_card"],
    [
        ["Vmax", "maximum"],
        ["Km", "Michaelis"],
        ["substrate", "[S]"],
        ["half"],
        ["rate", "velocity"],
    ],
    lambda: render.equation(
        [[n("v = V"), sub("max"), n(" [S] / (K"), sub("m"), n(" + [S])")]],
        where="where v is the reaction rate and [S] the substrate concentration; when [S] equals "
        "the Michaelis constant, the rate is half of the maximum rate.",
    ),
)

item(
    "eq-gaussian",
    "equation",
    "formula",
    "formula",
    ["text_card"],
    [
        ["mean", "μ"],
        ["standard deviation", "variance", "σ"],
        ["normal", "Gaussian"],
        ["bell", "peak", "symmetric"],
        ["normaliz", "integrates to one"],
    ],
    lambda: render.equation(
        [[n("f(x) = (1 / (σ√(2π))) · exp( −(x − μ)"), sup("2"), n(" / (2σ"), sup("2"), n(") )")]],
        where="the density of the normal distribution with mean μ and standard deviation σ.",
        label="(3)",
    ),
)

# ============================================================== tables
# Screenshots of tables are toured as figures (`features.table_tour`): `figure` is acceptable.

item(
    "table-ablation",
    "table",
    "results",
    "table",
    ["comparison", "figure"],
    [
        ["ablation"],
        ["attention"],
        ["residual"],
        ["augmentation"],
        ["drop", "decrease", "lower"],
        ["full model"],
    ],
    lambda: render.table(
        [
            ["Variant", "Top-1 (%)", "Top-5 (%)", "Δ Top-1"],
            ["Full model", "78.4", "94.1", "–"],
            ["w/o attention", "74.9", "92.0", "−3.5"],
            ["w/o residual", "71.2", "89.7", "−7.2"],
            ["w/o augmentation", "76.8", "93.3", "−1.6"],
        ],
        caption="Table 3: Ablation study on the validation set. Removing residual connections "
        "hurts the most.",
    ),
    notes="synthetic numbers",
)

item(
    "table-pretraining",
    "table",
    "results",
    "table",
    ["comparison", "figure"],
    [
        ["baseline"],
        ["pretraining"],
        ["distillation"],
        ["accuracy"],
        ["parameters", "params"],
        ["best", "highest", "improve"],
    ],
    lambda: render.table(
        [
            ["Method", "Params", "Acc. (%)", "F1", "Latency"],
            ["Baseline", "110M", "84.1", "0.832", "12 ms"],
            ["+ Pretraining", "110M", "87.6", "0.869", "12 ms"],
            ["+ Distillation", "66M", "86.9", "0.861", "7 ms"],
            ["Ours", "66M", "88.3", "0.877", "7 ms"],
        ],
        face="sans",
        size=18,
        grid=True,
    ),
    notes="synthetic numbers; no caption, so the crop is the table alone",
)

item(
    "table-lora-vs-full",
    "table",
    "results",
    "comparison",
    ["table", "figure"],
    [
        ["LoRA", "low-rank"],
        ["full fine-tuning", "full"],
        ["trainable parameters", "trainable"],
        ["memory"],
        ["accuracy"],
        ["trade-off", "cheaper", "fewer"],
    ],
    lambda: render.table(
        [
            ["", "Full fine-tuning", "LoRA (r = 8)"],
            ["Trainable params", "7.0B", "4.2M"],
            ["GPU memory", "112 GB", "18 GB"],
            ["Training time", "21 h", "6 h"],
            ["Accuracy (%)", "71.8", "71.1"],
        ],
        caption="Table 2: Full fine-tuning versus LoRA on the same 7B model.",
    ),
    notes="synthetic numbers; two things compared, so comparison fits best",
)

item(
    "table-models-zh",
    "table",
    "results",
    "table",
    ["comparison", "figure"],
    [
        ["参数量", "parameters"],
        ["准确率", "accuracy"],
        ["延迟", "latency"],
        ["大", "large"],
        ["权衡", "trade-off", "代价"],
    ],
    lambda: render.table(
        [
            ["模型", "参数量", "准确率", "延迟"],
            ["小型", "12M", "81.2%", "4 ms"],
            ["中型", "86M", "86.7%", "11 ms"],
            ["大型", "307M", "88.9%", "35 ms"],
        ],
        caption="表 1：三种规模模型的准确率与推理延迟。",
    ),
    language="zh",
    notes="synthetic numbers",
)

item(
    "table-trial",
    "table",
    "results",
    "table",
    ["comparison", "figure"],
    [
        ["placebo"],
        ["dose"],
        ["response rate", "response"],
        ["adverse event", "side effect"],
        ["p-value", "p <", "significan"],
    ],
    lambda: render.table(
        [
            ["Group", "n", "Response rate", "Adverse events", "p vs placebo"],
            ["Placebo", "120", "18%", "9%", "–"],
            ["Low dose", "118", "31%", "12%", "0.02"],
            ["High dose", "121", "44%", "21%", "<0.001"],
        ],
        caption="Table 2: Primary outcome at week 12 (synthetic trial).",
    ),
    notes="synthetic numbers",
)

item(
    "table-complexity",
    "table",
    "reference",
    "table",
    ["comparison", "figure"],
    [
        ["time complexity", "O("],
        ["self-attention"],
        ["recurrent", "RNN"],
        ["convolution"],
        ["sequential operations", "parallel"],
        ["path length"],
    ],
    lambda: render.table(
        [
            ["Layer type", "Complexity per layer", "Sequential ops", "Max path length"],
            ["Self-attention", "O(n² · d)", "O(1)", "O(1)"],
            ["Recurrent", "O(n · d²)", "O(n)", "O(n)"],
            ["Convolutional", "O(k · n · d²)", "O(1)", "O(log_k n)"],
        ],
        caption="Table 1: Cost of layer types for sequence length n and dimension d.",
    ),
)

# ============================================================== code

item(
    "code-partition",
    "code",
    "algorithm",
    "stepper",
    ["code_trace"],
    [["pivot"], ["partition"], ["swap"], ["index"], ["smaller", "less than", "<="]],
    lambda: render.code(
        "def partition(a, lo, hi):\n"
        "    pivot = a[hi]\n"
        "    i = lo - 1\n"
        "    for j in range(lo, hi):\n"
        "        if a[j] <= pivot:\n"
        "            i += 1\n"
        "            a[i], a[j] = a[j], a[i]\n"
        "    a[i + 1], a[hi] = a[hi], a[i + 1]\n"
        "    return i + 1\n"
    ),
)

item(
    "code-attention-numpy",
    "code",
    "implementation",
    "code_trace",
    ["stepper", "flow"],
    [
        ["query"],
        ["key"],
        ["scal", "sqrt"],
        ["softmax"],
        ["weighted sum", "weights @ v", "matmul"],
        ["max", "numerical stability", "stable"],
    ],
    lambda: render.code(
        "import numpy as np\n"
        "\n"
        "def attention(q, k, v):\n"
        "    d = q.shape[-1]\n"
        "    scores = q @ k.T / np.sqrt(d)\n"
        "    scores -= scores.max(axis=-1, keepdims=True)\n"
        "    weights = np.exp(scores)\n"
        "    weights /= weights.sum(axis=-1, keepdims=True)\n"
        "    return weights @ v\n"
    ),
)

item(
    "code-reverse-list-c",
    "code",
    "implementation",
    "code_trace",
    ["stepper"],
    [["pointer"], ["prev"], ["next"], ["reverse"], ["head"], ["NULL", "null"]],
    lambda: render.code(
        "struct node *reverse(struct node *head) {\n"
        "    struct node *prev = NULL;\n"
        "    while (head != NULL) {\n"
        "        struct node *next = head->next;\n"
        "        head->next = prev;\n"
        "        prev = head;\n"
        "        head = next;\n"
        "    }\n"
        "    return prev;\n"
        "}\n"
    ),
)

item(
    "code-debounce-js",
    "code",
    "implementation",
    "code_trace",
    ["stepper"],
    [
        ["timer", "setTimeout"],
        ["clearTimeout", "cancel", "reset"],
        ["delay", "wait"],
        ["closure"],
        ["last call", "most recent", "after"],
    ],
    lambda: render.code(
        "function debounce(fn, wait) {\n"
        "  let timer = null;\n"
        "  return function (...args) {\n"
        "    clearTimeout(timer);\n"
        "    timer = setTimeout(() => fn.apply(this, args), wait);\n"
        "  };\n"
        "}\n"
    ),
)

item(
    "code-train-loop",
    "code",
    "implementation",
    "code_trace",
    ["flow", "stepper"],
    [
        ["zero_grad", "reset the gradient", "clear"],
        ["forward"],
        ["loss"],
        ["backward"],
        ["step", "update"],
        ["epoch", "batch"],
    ],
    lambda: render.code(
        "for epoch in range(num_epochs):\n"
        "    for x, y in loader:\n"
        "        optimizer.zero_grad()\n"
        "        logits = model(x)\n"
        "        loss = loss_fn(logits, y)\n"
        "        loss.backward()\n"
        "        optimizer.step()\n"
        "    print(epoch, loss.item())\n"
    ),
)

item(
    "code-dijkstra",
    "code",
    "algorithm",
    "stepper",
    ["code_trace"],
    [
        ["priority queue", "heap"],
        ["distance", "dist"],
        ["relax"],
        ["shortest"],
        ["visited", "settled", "skip"],
        ["neighbo"],
    ],
    lambda: render.code(
        "import heapq\n"
        "\n"
        "def dijkstra(graph, source):\n"
        "    dist = {source: 0}\n"
        "    heap = [(0, source)]\n"
        "    while heap:\n"
        "        d, u = heapq.heappop(heap)\n"
        "        if d > dist[u]:\n"
        "            continue\n"
        "        for v, w in graph[u]:\n"
        "            if d + w < dist.get(v, float('inf')):\n"
        "                dist[v] = d + w\n"
        "                heapq.heappush(heap, (d + w, v))\n"
        "    return dist\n"
    ),
)

# ============================================================== charts (figures)
# A chart is a figure region and gets the figure tour (labels on the chart): `figure` is
# acceptable. The expected types predate the tour and are kept for the text-only route.

item(
    "chart-scaling",
    "chart",
    "figure",
    "text_card",
    ["table", "comparison", "figure"],
    [
        ["model size", "parameters", "size"],
        ["accuracy"],
        ["increase", "improve", "grow"],
        ["diminishing", "saturat", "flatten", "smaller gain"],
    ],
    lambda: render.figure(
        Chart(
            kind="bar",
            title="Accuracy vs. model size",
            categories=["S", "M", "L", "XL"],
            series=[("Accuracy", [62, 74, 81, 84])],
            y_label="Accuracy (%)",
            x_label="Model size",
        ),
        caption="Figure 3: Accuracy grows with model size, with diminishing returns beyond L "
        "(synthetic data).",
    ),
    ocr_scored=False,
    notes="figure: only short labels and a caption; text_card predates the figure tour",
)

item(
    "chart-overfitting",
    "chart",
    "figure",
    "text_card",
    ["comparison", "figure"],
    [
        ["training loss", "train"],
        ["validation loss", "validation"],
        ["overfitting", "overfit"],
        ["epoch"],
        ["early stopping", "rises", "increase"],
    ],
    lambda: render.figure(
        Chart(
            kind="line",
            title="Training and validation loss",
            categories=["0", "10", "20", "30", "40", "50"],
            series=[("train", [90, 55, 35, 24, 17, 12]), ("validation", [92, 60, 45, 42, 48, 57])],
            y_label="Loss (×100)",
            x_label="Epoch",
        ),
        caption="Figure 4: Validation loss starts to rise after epoch 30 while training loss "
        "keeps falling, a sign of overfitting (synthetic data).",
    ),
    ocr_scored=False,
)

item(
    "chart-grouped",
    "chart",
    "figure",
    "comparison",
    ["text_card", "table", "figure"],
    [["Method A"], ["Method B"], ["dataset"], ["higher", "outperform", "better"], ["accuracy"]],
    lambda: render.figure(
        Chart(
            kind="grouped_bar",
            title="Accuracy on three benchmarks",
            categories=["Dataset 1", "Dataset 2", "Dataset 3"],
            series=[("Method A", [71, 64, 80]), ("Method B", [76, 69, 79])],
            y_label="Accuracy (%)",
        ),
        caption="Figure 2: Method B beats Method A on two of three datasets (synthetic data).",
    ),
    ocr_scored=False,
)

item(
    "chart-latency-zh",
    "chart",
    "figure",
    "text_card",
    ["comparison", "table", "figure"],
    [
        ["延迟", "latency"],
        ["批大小", "batch size", "batch"],
        ["增加", "增长", "increase", "grow"],
        ["吞吐", "throughput", "线性"],
    ],
    lambda: render.figure(
        Chart(
            kind="line",
            title="推理延迟与批大小",
            categories=["1", "2", "4", "8", "16", "32"],
            series=[("延迟", [8, 9, 11, 16, 28, 54])],
            y_label="延迟 (ms)",
            y_max=60,
            y_ticks=(0, 20, 40, 60),
            x_label="批大小",
        ),
        caption="图 5：批大小超过 8 之后，推理延迟近似线性增长（合成数据）。",
    ),
    language="zh",
    ocr_scored=False,
)

# ============================================================== social-media posts

item(
    "social-test-time-compute",
    "social",
    "claim",
    "text_card",
    ["comparison"],
    [
        ["test-time compute", "inference compute", "test time"],
        ["parameters", "model size", "scaling"],
        ["math", "reasoning"],
        ["accuracy"],
        ["compute budget", "budget", "FLOPs"],
    ],
    lambda: render.post(
        name="Lena Ortiz",
        handle="@lena_ml · 3h",
        text="New paper! We find that spending more test-time compute (sampling and verifying "
        "more answers) beats scaling the model 4x on math reasoning, at the same total FLOPs. "
        "Small model + more thinking > big model + one shot.",
        chart=Chart(
            kind="line",
            title="Math accuracy vs. compute budget",
            categories=["1x", "2x", "4x", "8x"],
            series=[("more samples", [41, 52, 60, 66]), ("bigger model", [41, 47, 53, 56])],
            y_label="Accuracy (%)",
            y_max=80,
            y_ticks=(0, 20, 40, 60, 80),
        ),
        footer="128 replies   912 reposts   4.1K likes",
    ),
    ocr_scored=False,
    notes="fictional account and synthetic numbers",
)

item(
    "social-reading-tips",
    "social",
    "process",
    "flow",
    ["stepper", "text_card"],
    [
        ["abstract"],
        ["figures", "figure"],
        ["method"],
        ["skim", "first pass", "three passes", "passes"],
        ["conclusion", "results"],
    ],
    lambda: render.post(
        name="Dr. Sam Patel",
        handle="@sampatel_phd · 1d",
        text="How I read a paper in three passes: 1) Read the title, abstract and conclusion, "
        "and look at every figure (5 min). 2) Read the introduction and results, skipping the "
        "proofs (30 min). 3) Only if it matters for your work, re-derive the method and check "
        "the experiments line by line.",
        footer="64 replies   2.3K reposts   11K likes",
    ),
    notes="fictional account; text only",
)

item(
    "social-benchmark-zh",
    "social",
    "claim",
    "text_card",
    ["comparison", "figure"],
    [
        ["开源", "open-source", "open source"],
        ["闭源", "closed"],
        ["差距", "gap"],
        ["缩小", "narrow", "shrink"],
        ["基准", "benchmark"],
    ],
    lambda: render.post(
        name="AI 观察者",
        handle="@ai_watcher · 5小时前",
        text="一张图看懂：过去两年，开源模型与闭源模型在同一基准上的差距从 18 分缩小到了 4 分。"
        "差距还在，但已经不是一个时代的差距了。",
        chart=Chart(
            kind="grouped_bar",
            title="基准得分",
            categories=["2024 上", "2024 下", "2025 上", "2025 下"],
            series=[("闭源", [80, 84, 87, 89]), ("开源", [62, 72, 80, 85])],
            y_label="得分",
        ),
        footer="评论 320   转发 1.5K   赞 8.7K",
    ),
    language="zh",
    ocr_scored=False,
    notes="fictional account and synthetic numbers",
)
