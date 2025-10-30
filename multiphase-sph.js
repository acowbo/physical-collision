// 多相流体SPH模拟系统
class MultiphaseSPH {
    constructor() {
        this.canvas = document.getElementById('canvas');
        this.ctx = this.canvas.getContext('2d');
        this.particles = [];
        this.sources = [];
        this.recording = [];
        this.isRecording = false;
        this.isPlaying = false;
        this.playbackIndex = 0;
        this.timeStep = 0.005;
        this.gravity = new Vector(0, 9.8);
        this.boundary = { x: 0, y: 0, width: 0, height: 0 };
        this.neighborSearch = new Octree();
        this.worker = null;
        this.fps = 60;
        this.frameCount = 0;
        this.lastTime = performance.now();
        this.showTemperature = true;
        this.showForces = true;
        
        // SPH参数
        this.h = 0.1; // 光滑长度
        this.m = 0.01; // 粒子质量
        this.k = 100; // 压力常数
        this.mu = 0.1; // 粘度常数
        this.sigma = 0.01; // 表面张力常数
        this.gasConstant = 8.314;
        
        // 流体属性
        this.fluidProps = {
            water: { rho0: 1000, color: '#3498db', viscosity: 0.001, surfaceTension: 0.0728 },
            oil: { rho0: 800, color: '#8b4513', viscosity: 0.1, surfaceTension: 0.028 },
            gas: { rho0: 1.2, color: '#f1c40f', viscosity: 0.000018, surfaceTension: 0 },
            steam: { rho0: 0.6, color: '#ecf0f1', viscosity: 0.000019, surfaceTension: 0 }
        };
        
        // 相变参数
        this.boilingPoint = 100; // 沸点
        this.freezingPoint = 0; // 冰点
        this.heatOfVaporization = 2260; // 汽化热
        this.heatOfFusion = 334; // 熔化热
        
        this.init();
    }
    
    init() {
        this.resizeCanvas();
        window.addEventListener('resize', () => this.resizeCanvas());
        
        // 初始化WebWorker
        this.initWorker();
        
        // 绑定控制事件
        this.bindControls();
        
        // 开始动画循环
        this.animate();
    }
    
    initWorker() {
        this.worker = new Worker('sph-worker.js');
        
        this.worker.onmessage = (e) => {
            const { type, data } = e.data;
            
            if (type === 'particlesUpdated') {
                this.particles = data.particles.map(p => new Particle(p.x, p.y, p.type, p.vx, p.vy, p.rho, p.p, p.T, p.color));
                this.updateStats();
            } else if (type === 'error') {
                console.error('Worker error:', data);
            }
        };
        
        this.worker.onerror = (error) => {
            console.error('Worker error:', error);
            document.getElementById('worker-status').textContent = '错误';
        };
    }
    
    resizeCanvas() {
        this.canvas.width = this.canvas.offsetWidth;
        this.canvas.height = this.canvas.offsetHeight;
        this.boundary = { x: 0.1, y: 0.1, width: this.canvas.width / 100 - 0.2, height: this.canvas.height / 100 - 0.2 };
        
        if (this.worker) {
            this.worker.postMessage({
                type: 'updateBoundary',
                data: this.boundary
            });
        }
    }
    
    bindControls() {
        // 添加流体按钮
        document.getElementById('add-water').addEventListener('click', () => this.addFluid('water', 50));
        document.getElementById('add-oil').addEventListener('click', () => this.addFluid('oil', 50));
        document.getElementById('add-gas').addEventListener('click', () => this.addFluid('gas', 50));
        
        // 添加热源/冷源按钮
        document.getElementById('add-heater').addEventListener('click', () => this.addSource('heater', 100));
        document.getElementById('add-cooler').addEventListener('click', () => this.addSource('cooler', 0));
        
        // 录制回放按钮
        document.getElementById('record-btn').addEventListener('click', () => this.toggleRecording());
        document.getElementById('playback-btn').addEventListener('click', () => this.togglePlayback());
        document.getElementById('clear-btn').addEventListener('click', () => this.clearParticles());
        
        // 时间步长控制
        const timeStepSlider = document.getElementById('time-step');
        const timeStepValue = document.getElementById('time-step-value');
        timeStepSlider.addEventListener('input', (e) => {
            this.timeStep = parseFloat(e.target.value);
            timeStepValue.textContent = this.timeStep.toFixed(3);
            
            if (this.worker) {
                this.worker.postMessage({
                    type: 'updateTimeStep',
                    data: this.timeStep
                });
            }
        });
        
        // 显示选项
        document.getElementById('show-temp').addEventListener('change', (e) => {
            this.showTemperature = e.target.checked;
        });
        
        document.getElementById('show-forces').addEventListener('change', (e) => {
            this.showForces = e.target.checked;
        });
    }
    
    addFluid(type, count = 50) {
        const props = this.fluidProps[type];
        const particles = [];
        
        for (let i = 0; i < count; i++) {
            const x = this.boundary.x + Math.random() * (this.boundary.width - 0.5) + 0.25;
            const y = this.boundary.y + Math.random() * 0.5;
            const particle = new Particle(x, y, type);
            particles.push(particle);
            this.particles.push(particle);
        }
        
        if (this.worker) {
            this.worker.postMessage({
                type: 'addParticles',
                data: particles
            });
        }
    }
    
    addSource(type, temperature) {
        const x = this.boundary.x + Math.random() * (this.boundary.width - 0.5) + 0.25;
        const y = this.boundary.y + Math.random() * (this.boundary.height - 0.5) + 0.25;
        
        const source = {
            id: Date.now(),
            x: x,
            y: y,
            type: type,
            temperature: temperature,
            radius: 0.3,
            power: type === 'heater' ? 500 : -500
        };
        
        this.sources.push(source);
        this.createSourceElement(source);
        
        if (this.worker) {
            this.worker.postMessage({
                type: 'addSources',
                data: [source]
            });
        }
    }
    
    createSourceElement(source) {
        const element = document.createElement('div');
        element.className = `source-indicator ${source.type}`;
        element.style.left = `${source.x * 100}px`;
        element.style.top = `${source.y * 100}px`;
        element.draggable = true;
        element.dataset.sourceId = source.id; // 添加数据源ID以便拖拽时定位
        
        // 添加拖拽事件处理
        let isDragging = false;
        let draggedSource = null;
        let offsetX = 0;
        let offsetY = 0;
        
        element.addEventListener('mousedown', (e) => {
            isDragging = true;
            draggedSource = source;
            const rect = element.getBoundingClientRect();
            offsetX = e.clientX - rect.left;
            offsetY = e.clientY - rect.top;
            e.preventDefault();
        });
        
        document.addEventListener('mousemove', (e) => {
            if (isDragging && draggedSource) {
                const rect = this.canvas.getBoundingClientRect();
                const mouseX = e.clientX - rect.left;
                const mouseY = e.clientY - rect.top;
                
                // 转换为模拟坐标系
                draggedSource.x = mouseX / 100;
                draggedSource.y = mouseY / 100;
                
                // 更新DOM元素位置
                element.style.left = `${mouseX - offsetX}px`;
                element.style.top = `${mouseY - offsetY}px`;
                
                // 更新热源位置到Worker
                if (this.worker) {
                    this.worker.postMessage({ type: 'updateSources', data: this.sources });
                }
            }
        });
        
        document.addEventListener('mouseup', () => {
            isDragging = false;
            draggedSource = null;
        });
        
        document.getElementById('canvas-container').appendChild(element);
    }
    
    toggleRecording() {
        this.isRecording = !this.isRecording;
        const btn = document.getElementById('record-btn');
        const indicator = document.getElementById('recording-indicator');
        
        if (this.isRecording) {
            this.recording = [];
            btn.textContent = '停止录制';
            btn.style.background = '#c0392b';
            indicator.style.display = 'block';
        } else {
            btn.textContent = '开始录制';
            btn.style.background = '#e94560';
            indicator.style.display = 'none';
            document.getElementById('playback-btn').disabled = false;
        }
    }
    
    togglePlayback() {
        this.isPlaying = !this.isPlaying;
        const btn = document.getElementById('playback-btn');
        
        if (this.isPlaying) {
            this.playbackIndex = 0;
            btn.textContent = '停止回放';
            btn.style.background = '#c0392b';
        } else {
            btn.textContent = '回放';
            btn.style.background = '#e94560';
        }
    }
    
    clearParticles() {
        this.particles = [];
        this.sources = [];
        this.recording = [];
        this.isRecording = false;
        this.isPlaying = false;
        
        document.getElementById('record-btn').textContent = '开始录制';
        document.getElementById('record-btn').style.background = '#e94560';
        document.getElementById('playback-btn').textContent = '回放';
        document.getElementById('playback-btn').style.background = '#e94560';
        document.getElementById('playback-btn').disabled = true;
        document.getElementById('recording-indicator').style.display = 'none';
        
        // 移除所有热源/冷源元素
        document.querySelectorAll('.source-indicator').forEach(el => el.remove());
        
        if (this.worker) {
            this.worker.postMessage({
                type: 'clearParticles'
            });
        }
    }
    
    animate() {
        const currentTime = performance.now();
        const deltaTime = (currentTime - this.lastTime) / 1000;
        this.lastTime = currentTime;
        
        // 更新FPS
        this.frameCount++;
        if (currentTime - this.lastTimeFPS > 1000) {
            this.fps = Math.round((this.frameCount * 1000) / (currentTime - this.lastTimeFPS));
            document.getElementById('fps').textContent = this.fps;
            this.frameCount = 0;
            this.lastTimeFPS = currentTime;
        }
        
        if (this.isPlaying) {
            this.playback();
        } else {
            this.update();
            this.render();
            
            if (this.isRecording) {
                this.recordFrame();
            }
        }
        
        requestAnimationFrame(() => this.animate());
    }
    
    update() {
        if (this.worker && this.particles.length > 0) {
            this.worker.postMessage({
                type: 'update',
                data: {
                    timeStep: this.timeStep,
                    gravity: this.gravity,
                    h: this.h,
                    m: this.m,
                    k: this.k,
                    mu: this.mu,
                    sigma: this.sigma,
                    gasConstant: this.gasConstant,
                    fluidProps: this.fluidProps,
                    boilingPoint: this.boilingPoint,
                    freezingPoint: this.freezingPoint,
                    heatOfVaporization: this.heatOfVaporization,
                    heatOfFusion: this.heatOfFusion
                }
            });
        }
    }
    
    render() {
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        
        // 绘制边界
        this.ctx.strokeStyle = '#0f3460';
        this.ctx.lineWidth = 2;
        this.ctx.strokeRect(
            this.boundary.x * 100,
            this.boundary.y * 100,
            this.boundary.width * 100,
            this.boundary.height * 100
        );
        
        // 绘制粒子
        const centerX = this.canvas.width / 2;
        const centerY = this.canvas.height / 2;
        const maxDistance = Math.sqrt(centerX * centerX + centerY * centerY);
        
        this.particles.forEach(particle => {
            const screenX = particle.x * 100;
            const screenY = particle.y * 100;
            const distance = Math.sqrt((screenX - centerX) ** 2 + (screenY - centerY) ** 2);
            
            // LOD: 根据距离调整粒子大小
            const radius = Math.max(1, 3 * (1 - distance / maxDistance));
            
            this.ctx.beginPath();
            this.ctx.arc(screenX, screenY, radius, 0, Math.PI * 2);
            
            if (this.showTemperature) {
                // 使用HSL颜色空间更好地表示温度
                const tempRatio = Math.max(0, Math.min(1, (particle.T - 0) / 200));
                const hue = 240 - tempRatio * 240; // 240 = 蓝色（冷）, 0 = 红色（热）
                this.ctx.fillStyle = `hsl(${hue}, 100%, 50%)`;
            } else {
                this.ctx.fillStyle = particle.color;
            }
            
            this.ctx.fill();
            
            // 绘制力场
            if (this.showForces && particle.force) {
                this.ctx.strokeStyle = 'rgba(233, 69, 96, 0.5)';
                this.ctx.lineWidth = 1;
                this.ctx.beginPath();
                this.ctx.moveTo(screenX, screenY);
                this.ctx.lineTo(
                    screenX + particle.force.x * 0.01 * 100,
                    screenY + particle.force.y * 0.01 * 100
                );
                this.ctx.stroke();
            }
        });
        
        // 绘制热源/冷源范围
        this.sources.forEach(source => {
            const gradient = this.ctx.createRadialGradient(
                source.x * 100,
                source.y * 100,
                0,
                source.x * 100,
                source.y * 100,
                source.radius * 100
            );
            
            if (source.type === 'heater') {
                gradient.addColorStop(0, 'rgba(233, 69, 96, 0.3)');
                gradient.addColorStop(1, 'rgba(233, 69, 96, 0)');
            } else {
                gradient.addColorStop(0, 'rgba(52, 152, 219, 0.3)');
                gradient.addColorStop(1, 'rgba(52, 152, 219, 0)');
            }
            
            this.ctx.fillStyle = gradient;
            this.ctx.beginPath();
            this.ctx.arc(source.x * 100, source.y * 100, source.radius * 100, 0, Math.PI * 2);
            this.ctx.fill();
        });
    }
    
    recordFrame() {
        const frame = {
            particles: this.particles.map(p => ({
                x: p.x,
                y: p.y,
                type: p.type,
                vx: p.v.x,
                vy: p.v.y,
                rho: p.rho,
                p: p.p,
                T: p.T,
                color: p.color
            })),
            timestamp: Date.now()
        };
        
        this.recording.push(frame);
    }
    
    playback() {
        if (this.playbackIndex >= this.recording.length) {
            this.isPlaying = false;
            document.getElementById('playback-btn').textContent = '回放';
            document.getElementById('playback-btn').style.background = '#e94560';
            return;
        }
        
        const frame = this.recording[this.playbackIndex];
        this.particles = frame.particles.map(p => new Particle(p.x, p.y, p.type, p.vx, p.vy, p.rho, p.p, p.T, p.color));
        this.render();
        this.playbackIndex++;
    }
    
    updateStats() {
        const counts = {
            water: 0,
            oil: 0,
            gas: 0,
            steam: 0
        };
        
        this.particles.forEach(p => {
            if (counts[p.type] !== undefined) {
                counts[p.type]++;
            }
        });
        
        document.getElementById('water-count').textContent = counts.water;
        document.getElementById('oil-count').textContent = counts.oil;
        document.getElementById('gas-count').textContent = counts.gas;
        document.getElementById('steam-count').textContent = counts.steam;
        document.getElementById('total-count').textContent = this.particles.length;
    }
}

// 粒子类
class Particle {
    constructor(x, y, type, vx = 0, vy = 0, rho = 0, p = 0, T = 25, color = '#3498db') {
        this.x = x;
        this.y = y;
        this.v = new Vector(vx, vy);
        this.a = new Vector(0, 0);
        this.force = new Vector(0, 0);
        this.rho = rho;
        this.p = p;
        this.T = T;
        this.type = type;
        this.color = color;
        this.id = Math.random().toString(36).substr(2, 9);
    }
    
    update(dt) {
        this.v.add(this.a.multiply(dt));
        this.x += this.v.x * dt;
        this.y += this.v.y * dt;
        this.a.set(0, 0);
    }
    
    addForce(f) {
        this.force.add(f);
        this.a.add(f);
    }
}

// 向量类
class Vector {
    constructor(x = 0, y = 0) {
        this.x = x;
        this.y = y;
    }
    
    set(x, y) {
        this.x = x;
        this.y = y;
        return this;
    }
    
    add(v) {
        this.x += v.x;
        this.y += v.y;
        return this;
    }
    
    subtract(v) {
        this.x -= v.x;
        this.y -= v.y;
        return this;
    }
    
    multiply(scalar) {
        this.x *= scalar;
        this.y *= scalar;
        return this;
    }
    
    divide(scalar) {
        if (scalar !== 0) {
            this.x /= scalar;
            this.y /= scalar;
        }
        return this;
    }
    
    magnitude() {
        return Math.sqrt(this.x * this.x + this.y * this.y);
    }
    
    normalize() {
        const mag = this.magnitude();
        if (mag !== 0) {
            this.divide(mag);
        }
        return this;
    }
    
    dot(v) {
        return this.x * v.x + this.y * v.y;
    }
    
    distance(v) {
        return Math.sqrt(Math.pow(this.x - v.x, 2) + Math.pow(this.y - v.y, 2));
    }
    
    clone() {
        return new Vector(this.x, this.y);
    }
}

// 八叉树类（简化2D版本）
class Octree {
    constructor(boundary, capacity = 4) {
        this.boundary = boundary || { x: 0, y: 0, width: 10, height: 10 };
        this.capacity = capacity;
        this.particles = [];
        this.divided = false;
    }
    
    insert(particle) {
        if (!this.contains(particle)) return false;
        
        if (this.particles.length < this.capacity) {
            this.particles.push(particle);
            return true;
        } else {
            if (!this.divided) {
                this.subdivide();
            }
            
            if (this.nw.insert(particle)) return true;
            if (this.ne.insert(particle)) return true;
            if (this.sw.insert(particle)) return true;
            if (this.se.insert(particle)) return true;
            
            return false;
        }
    }
    
    subdivide() {
        const x = this.boundary.x;
        const y = this.boundary.y;
        const w = this.boundary.width / 2;
        const h = this.boundary.height / 2;
        
        this.nw = new Octree({ x: x, y: y, width: w, height: h }, this.capacity);
        this.ne = new Octree({ x: x + w, y: y, width: w, height: h }, this.capacity);
        this.sw = new Octree({ x: x, y: y + h, width: w, height: h }, this.capacity);
        this.se = new Octree({ x: x + w, y: y + h, width: w, height: h }, this.capacity);
        
        this.divided = true;
    }
    
    contains(particle) {
        return (
            particle.x >= this.boundary.x &&
            particle.x < this.boundary.x + this.boundary.width &&
            particle.y >= this.boundary.y &&
            particle.y < this.boundary.y + this.boundary.height
        );
    }
    
    query(range, found = []) {
        if (!this.intersects(range)) return found;
        
        for (let particle of this.particles) {
            if (this.inRange(particle, range)) {
                found.push(particle);
            }
        }
        
        if (this.divided) {
            this.nw.query(range, found);
            this.ne.query(range, found);
            this.sw.query(range, found);
            this.se.query(range, found);
        }
        
        return found;
    }
    
    intersects(range) {
        return (
            range.x < this.boundary.x + this.boundary.width &&
            range.x + range.width > this.boundary.x &&
            range.y < this.boundary.y + this.boundary.height &&
            range.y + range.height > this.boundary.y
        );
    }
    
    inRange(particle, range) {
        return (
            particle.x >= range.x &&
            particle.x < range.x + range.width &&
            particle.y >= range.y &&
            particle.y < range.y + range.height
        );
    }
    
    clear() {
        this.particles = [];
        this.divided = false;
        this.nw = null;
        this.ne = null;
        this.sw = null;
        this.se = null;
    }
}

// 初始化系统
window.addEventListener('load', () => {
    new MultiphaseSPH();
});