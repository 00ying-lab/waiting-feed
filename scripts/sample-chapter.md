# The Art of Unix Programming

## Chapter 1: Philosophy - Everything is a File
Unix's core design philosophy is treating everything as a file. Ken Thompson and Dennis Ritchie made a deliberate choice at Bell Labs: instead of writing specialized interfaces for each device type, they created a unified abstraction layer. In Unix, hard disk files, keyboard input, network sockets, and even inter-process communication all use the same interface: file descriptors. You can use read() to read from disk, and the same read() to read from a network connection. This uniformity means you learn one set of operations and can operate on everything. Shell pipes derive their power from this - each program does one thing, combining through uniform text stream interfaces to produce capabilities far exceeding the sum of their parts.

## Chapter 2: The Unix Way - Small Programs, Single Purpose
Unix encourages writing small programs that each do one thing well. Rather than monolithic applications, Unix tools are designed to be combined. The pipe operator is the manifestation of this philosophy - it allows the output of one program to become the input of another, creating ad-hoc pipelines that solve complex problems without requiring a specialized tool for each combination. This principle later influenced microservices architecture - services should be small, focused, and composable through standard interfaces.

## Chapter 3: Text as Universal Interface
Unix uses plain text as the universal data format. Not JSON, not XML, not Protocol Buffers - plain text. The reasoning: text is human-readable, easy to debug, and can be processed by any tool. When every program speaks text, you can chain them together without translation layers. The cost is parsing overhead, but in 99% of cases the flexibility of text outweighs the performance cost. This principle is still visible in modern DevOps - log aggregation, configuration management, and CI/CD pipelines all depend heavily on text-based interfaces.
