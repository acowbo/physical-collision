// SPH WebWorker

// 导入所需的类（在Worker中重新定义）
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

// SPHWorker类
class SPHWorker {
    constructor() {
        this.particles = [];
        this.sources = [];
        this.boundary = { x: 0, y: 0, width: 10, height: 10 };
        this.octree = new Octree(this.boundary);
        this.params = {};
        
        this.init();
    }
    
    init() {
        self.onmessage = (e) => {
            const { type, data } = e.data;
            
            try {
                switch (type) {
                case 'addParticles':
                    this.addParticles(data);
                    break;
                case 'addSources':
                    this.addSources(data);
                    break;
                case 'updateSources':
                    this.updateSources(data);
                    break;
                case 'updateBoundary':
                    this.updateBoundary(data);
                    break;
                case 'updateTimeStep':
                    this.params.timeStep = data;
                    break;
                case 'clearParticles':
                    this.clearParticles();
                    break;
                case 'update':
                    this.update(data);
                    break;
            }
            } catch (error) {
                self.postMessage({ type: 'error', data: error.message });
            }
        };
    }
    
    addParticles(particlesData) {
        const particles = particlesData.map(p => 
            new Particle(p.x, p.y, p.type, p.v ? p.v.x : 0, p.v ? p.v.y : 0, p.rho, p.p, p.T, p.color)
        );
        this.particles.push(...particles);
    }
    
    addSources(sourcesData) {
        this.sources.push(...sourcesData);
    }
    
    updateBoundary(boundary) {
        this.boundary = boundary;
        this.octree = new Octree(boundary);
    }
    
    updateSources(sources) {
        this.sources = sources;
    }
    
    clearParticles() {
        this.particles = [];
        this.sources = [];
        this.octree.clear();
    }
    
    update(params) {
        this.params = { ...this.params, ...params };
        
        if (this.particles.length === 0) return;
        
        // 构建八叉树
        this.octree.clear();
        this.particles.forEach(particle => {
            this.octree.insert(particle);
        });
        
        // 计算密度和压力
        this.computeDensityPressure();
        
        // 计算所有力
        this.computeForces();
        
        // 热传导和相变
        this.heatTransfer();
        this.phaseTransition();
        
        // 更新粒子
        this.updateParticles();
        
        // 边界处理
        this.handleBoundaries();
        
        // 发送更新后的粒子数据
        self.postMessage({
            type: 'particlesUpdated',
            data: {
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
                }))
            }
        });
    }
    
    computeDensityPressure() {
        const { h, m, k, fluidProps } = this.params;
        
        this.particles.forEach(pi => {
            pi.rho = 0;
            
            // 使用八叉树查找邻居
            const range = { x: pi.x - h, y: pi.y - h, width: 2 * h, height: 2 * h };
            const neighbors = this.octree.query(range);
            
            neighbors.forEach(pj => {
                const r = new Vector(pi.x - pj.x, pi.y - pj.y);
                const rMag = r.magnitude();
                
                if (rMag < h && rMag > 0) {
                    // 多项式核函数
                    const w = this.polynomialKernel(rMag, h);
                    pi.rho += m * w;
                }
            });
            
            // 计算压力
            const props = fluidProps[pi.type] || fluidProps.water;
            const rho0 = props.rho0;
            
            if (pi.type === 'gas' || pi.type === 'steam') {
                // 理想气体状态方程
                pi.p = this.params.gasConstant * pi.T * pi.rho;
            } else {
                // 液体状态方程
                pi.p = k * (pi.rho - rho0);
            }
            
            // 确保压力非负
            pi.p = Math.max(0, pi.p);
        });
    }
    
    computeForces() {
        const { h, m, k, mu, sigma, fluidProps } = this.params;
        
        this.particles.forEach(pi => {
            pi.force.set(0, 0);
            
            // 使用八叉树查找邻居
            const range = { x: pi.x - h, y: pi.y - h, width: 2 * h, height: 2 * h };
            const neighbors = this.octree.query(range);
            
            let pressureForce = new Vector(0, 0);
            let viscosityForce = new Vector(0, 0);
            let surfaceTensionForce = new Vector(0, 0);
            let interphaseForce = new Vector(0, 0);
            
            neighbors.forEach(pj => {
                if (pi.id === pj.id) return;
                
                const r = new Vector(pi.x - pj.x, pi.y - pj.y);
                const rMag = r.magnitude();
                
                if (rMag < h && rMag > 0) {
                    const rNorm = r.clone().normalize();
                    
                    // 压力力
                    const wGrad = this.polynomialKernelGradient(r, rMag, h);
                    const pressureTerm = -m * (pi.p / (pi.rho * pi.rho) + pj.p / (pj.rho * pj.rho));
                    pressureForce.add(wGrad.multiply(pressureTerm));
                    
                    // 粘度力
                    const vDiff = pj.v.clone().subtract(pi.v);
                    const viscosityTerm = mu * m / pj.rho;
                    const wLaplacian = this.polynomialKernelLaplacian(rMag, h);
                    viscosityForce.add(vDiff.multiply(viscosityTerm * wLaplacian));
                    
                    // 表面张力
                    if (pi.type !== 'gas' && pi.type !== 'steam') {
                        const props = fluidProps[pi.type];
                        const surfaceTensionTerm = -sigma * m / pj.rho;
                        surfaceTensionForce.add(rNorm.multiply(surfaceTensionTerm * wGrad.magnitude()));
                    }
                    
                    // 相间作用力
                    if (pi.type !== pj.type) {
                        const interphaseTerm = this.computeInterphaseForce(pi, pj, r, rMag, h);
                        interphaseForce.add(interphaseTerm);
                    }
                }
            });
            
            // 添加重力
            const gravityForce = this.params.gravity.clone().multiply(pi.rho);
            
            // 总和所有力
            pi.addForce(pressureForce);
            pi.addForce(viscosityForce);
            pi.addForce(surfaceTensionForce);
            pi.addForce(interphaseForce);
            pi.addForce(gravityForce);
        });
    }
    
    heatTransfer() {
        const { h, m } = this.params;
        const thermalConductivity = 0.5;
        
        // 粒子间热传导
        this.particles.forEach(pi => {
            const range = { x: pi.x - h, y: pi.y - h, width: 2 * h, height: 2 * h };
            const neighbors = this.octree.query(range);
            
            neighbors.forEach(pj => {
                if (pi.id === pj.id) return;
                
                const r = new Vector(pi.x - pj.x, pi.y - pj.y);
                const rMag = r.magnitude();
                
                if (rMag < h && rMag > 0) {
                    const w = this.polynomialKernel(rMag, h);
                    const heatFlow = thermalConductivity * (pj.T - pi.T) * w * m;
                    pi.T += heatFlow / (pi.rho * 1000); // 假设比热容为1000
                }
            });
        });
        
        // 热源/冷源热传递
        this.sources.forEach(source => {
            this.particles.forEach(particle => {
                const r = new Vector(particle.x - source.x, particle.y - source.y);
                const rMag = r.magnitude();
                
                if (rMag < source.radius) {
                    const heatTransfer = source.power * (1 - rMag / source.radius) * 0.001;
                    particle.T += heatTransfer / (particle.rho * 1000);
                }
            });
        });
        
        // 温度限制
        this.particles.forEach(particle => {
            particle.T = Math.max(0, particle.T);
        });
    }
    
    phaseTransition() {
        const { boilingPoint, freezingPoint, heatOfVaporization, fluidProps } = this.params;
        
        for (let i = this.particles.length - 1; i >= 0; i--) {
            const particle = this.particles[i];
            
            // 水 -> 蒸汽
            if (particle.type === 'water' && particle.T >= boilingPoint) {
                const energyAvailable = particle.rho * 1000 * (particle.T - boilingPoint);
                
                if (energyAvailable >= heatOfVaporization) {
                    // 完全相变
                    particle.type = 'steam';
                    particle.color = fluidProps.steam.color;
                    particle.T = boilingPoint;
                    particle.rho = fluidProps.steam.rho0;
                    
                    // 蒸汽上升
                    particle.v.y -= 2;
                } else {
                    // 部分相变（简化处理）
                    particle.T = boilingPoint;
                }
            }
            
            // 蒸汽 -> 水
            if (particle.type === 'steam' && particle.T < boilingPoint - 10) {
                particle.type = 'water';
                particle.color = fluidProps.water.color;
                particle.rho = fluidProps.water.rho0;
            }
            
            // 油的相变（简化）
            if (particle.type === 'oil' && particle.T >= 300) {
                particle.type = 'gas';
                particle.color = fluidProps.gas.color;
                particle.rho = fluidProps.gas.rho0;
            }
        }
    }
    
    computeInterphaseForce(pi, pj, r, rMag, h) {
        const { fluidProps } = this.params;
        const propi = fluidProps[pi.type];
        const propj = fluidProps[pj.type];
        
        // 密度差异力
        const densityDiff = Math.abs(pi.rho - pj.rho);
        const densityForce = r.clone().normalize().multiply(densityDiff * 0.1);
        
        // 表面张力差异
        const surfaceTensionDiff = Math.abs(propi.surfaceTension - propj.surfaceTension);
        const surfaceForce = r.clone().normalize().multiply(surfaceTensionDiff * 0.01);
        
        // 相间排斥力
        const repulsionForce = r.clone().normalize().multiply(0.5 / (rMag * rMag + 0.01));
        
        return densityForce.add(surfaceForce).add(repulsionForce);
    }
    
    updateParticles() {
        const dt = this.params.timeStep;
        
        this.particles.forEach(particle => {
            particle.update(dt);
        });
    }
    
    handleBoundaries() {
        const { x, y, width, height } = this.boundary;
        const damping = 0.5;
        const thickness = 0.05;
        
        this.particles.forEach(particle => {
            // 底部边界
            if (particle.y > y + height - thickness) {
                particle.y = y + height - thickness;
                particle.v.y *= -damping;
            }
            
            // 顶部边界
            if (particle.y < y + thickness) {
                particle.y = y + thickness;
                particle.v.y *= -damping;
            }
            
            // 左侧边界
            if (particle.x < x + thickness) {
                particle.x = x + thickness;
                particle.v.x *= -damping;
            }
            
            // 右侧边界
            if (particle.x > x + width - thickness) {
                particle.x = x + width - thickness;
                particle.v.x *= -damping;
            }
        });
    }
    
    // 多项式核函数
    polynomialKernel(r, h) {
        if (r < 0 || r > h) return 0;
        
        const volume = Math.PI * Math.pow(h, 4) / 2;
        const value = (h * h - r * r) * (h * h - r * r);
        
        return value / volume;
    }
    
    polynomialKernelGradient(rVec, r, h) {
        if (r < 0 || r > h) return new Vector(0, 0);
        
        const gradient = rVec.clone().multiply(-4 * r * (h * h - r * r) / (Math.PI * Math.pow(h, 4) / 2));
        
        return gradient;
    }
    
    polynomialKernelLaplacian(r, h) {
        if (r < 0 || r > h) return 0;
        
        const laplacian = (4 / (Math.PI * Math.pow(h, 4) / 2)) * (h * h - 3 * r * r);
        
        return laplacian;
    }
}

// 初始化Worker
const worker = new SPHWorker();